package world

import (
	"crypto/bech32"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/bot/v1"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

var (
	alice = user("alice")
	bob   = user("bob")
	carol = user("carol")
)

// user makes a valid address out of a short name.
func user(name string) address {
	raw := []byte("____________________")
	copy(raw, name)
	bits, err := bech32.ConvertBits(raw, 8, 5, true)
	if err != nil {
		panic(err)
	}
	a, err := bech32.Encode("g", bits)
	if err != nil {
		panic(err)
	}
	return address(a)
}

const epochSeconds = 60

// fresh starts a season of short epochs; test blocks are 5 seconds apart.
func fresh(cur realm, turns int) {
	testing.SetRealm(testing.NewUserRealm(admin))
	NewSeason(cross(cur), epochSeconds, turns)
}

func nextEpoch() { testing.SkipHeights(epochSeconds / 5) }

func join(cur realm, t *testing.T, a address) int {
	testing.SetRealm(testing.NewUserRealm(a))
	return Join(cross(cur))
}

func play(cur realm, a address, turn int, commitment, orders, salt string) {
	testing.SetRealm(testing.NewUserRealm(a))
	Play(cross(cur), turn, commitment, orders, salt)
}

func panics(t *testing.T, want string, f func()) {
	t.Helper()
	r := revive(f)
	if r == nil {
		t.Fatalf("no panic, want %q", want)
	}
	if got := r.(string); !strings.Contains(got, want) {
		t.Fatalf("panic %q, want %q", got, want)
	}
}

// keep returns player p's keep.
func keep(p int) int {
	w := current.world
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == p && tile.Building == engine.Keep {
			return i
		}
	}
	return -1
}

func crankAll(cur realm) {
	for Crank(cross(cur), maxStep) != "nothing to do" {
	}
}

func TestJoin(cur realm, t *testing.T) {
	fresh(cur, 10)
	if p := join(cur, t, alice); p != 1 {
		t.Fatalf("alice is player %d", p)
	}
	if p := join(cur, t, bob); p != 2 {
		t.Fatalf("bob is player %d", p)
	}
	panics(t, "still holds land", func() { join(cur, t, alice) })
	if current.world.Player(1).Shield != mapConfig.Shield {
		t.Fatalf("shield = %d", current.world.Player(1).Shield)
	}
}

func TestATurnFromCommitToReplay(cur realm, t *testing.T) {
	fresh(cur, 10)
	p := join(cur, t, alice)
	orders := "R:" + strconv.Itoa(keep(p)) + ":0:5"
	before := current.world.Tile(keep(p)).Units

	play(cur, alice, 1, Commitment(1, p, orders, "saltsalt"), "", "")
	if Crank(cross(cur), maxStep) != "nothing to do" {
		t.Fatal("turn 1 resolved during its own epoch")
	}
	nextEpoch()
	play(cur, alice, 2, "", orders, "saltsalt")
	if Crank(cross(cur), maxStep) != "nothing to do" {
		t.Fatal("turn 1 resolved during its reveal epoch")
	}
	nextEpoch()
	if got := Crank(cross(cur), maxStep); got != "turn 1 resolved" {
		t.Fatalf("crank: %q", got)
	}
	if got := current.world.Tile(keep(p)).Units; got[engine.Spear] != before[engine.Spear]+5 {
		t.Fatalf("units %v, before %v", got, before)
	}
	if got := Crank(cross(cur), maxStep); got != "nothing to do" {
		t.Fatalf("turn 2 is not due yet, crank: %q", got)
	}
	page := Render("turn/1")
	for _, want := range []string{"**matches**", orders, "recruited 5 spearmen"} {
		if !strings.Contains(page, want) {
			t.Fatalf("turn page lacks %q:\n%s", want, page)
		}
	}
	if !strings.Contains(Replay(1), `"matches":true`) {
		t.Fatal(Replay(1))
	}
}

func TestPlayChecksTheTurn(cur realm, t *testing.T) {
	fresh(cur, 10)
	p := join(cur, t, alice)
	panics(t, "turn 1 is open now, not turn 2", func() { play(cur, alice, 2, "", "", "") })
	panics(t, "join the world first", func() { play(cur, bob, 1, "", "", "") })

	play(cur, alice, 1, Commitment(1, p, "", "saltsalt"), "", "")
	nextEpoch()
	panics(t, "do not match", func() { play(cur, alice, 2, "", "", "wrongsalt") })
	play(cur, alice, 2, "", "", "saltsalt") // a failed reveal can be tried again
	panics(t, "nothing to reveal for turn 2", func() {
		nextEpoch()
		play(cur, alice, 3, "", "", "saltsalt")
	})
}

// The penalty is for breaking a commitment, not for staying out of a turn.
func TestOnlyABrokenCommitmentCostsGold(cur realm, t *testing.T) {
	fresh(cur, 10)
	a, b := join(cur, t, alice), join(cur, t, bob)
	play(cur, alice, 1, Commitment(1, a, "", "saltsalt"), "", "") // and never reveals
	nextEpoch()
	nextEpoch()
	crankAll(cur)
	ga, gb := current.world.Player(a).Gold, current.world.Player(b).Gold
	if ga >= gb || gb-ga != gb*engine.ForfeitPercent/100 {
		t.Fatalf("alice %d gold, bob %d", ga, gb)
	}
	if !strings.Contains(Render("turn/1"), "never revealed them: Player 1.") {
		t.Fatal(Render("turn/1"))
	}
}

// Many turns of three scripted players: every replay must match, across
// checkpoints, joins and respawns.
func TestReplaysMatchTheRecord(cur realm, t *testing.T) {
	fresh(cur, 30)
	players := []address{alice, bob, carol}
	for _, a := range players[:2] {
		join(cur, t, a)
	}
	salt := "salt1234"
	var sealed []string // last turn's orders of each player
	for turn := 1; turn <= 26; turn++ {
		if turn == 5 {
			join(cur, t, carol) // a newcomer mid-season
		}
		now := make([]string, current.world.NumPlayers())
		for p := 1; p <= len(now); p++ {
			now[p-1] = engine.FormatOrders(bot.Orders(current.world, p, bot.Styles(p)))
			reveal, revealSalt := "", ""
			if p <= len(sealed) {
				reveal, revealSalt = sealed[p-1], salt
			}
			play(cur, players[p-1], turn, Commitment(turn, p, now[p-1], salt), reveal, revealSalt)
		}
		sealed = now
		nextEpoch()
		crankAll(cur)
		for p := 1; p <= current.world.NumPlayers(); p++ {
			if current.world.Player(p).Tiles == 0 {
				join(cur, t, players[p-1])
			}
		}
	}
	if current.resolved != 25 || len(current.checkpoints) < 4 {
		t.Fatalf("resolved %d turns, %d checkpoints", current.resolved, len(current.checkpoints))
	}
	fights := 0
	for turn := 1; turn <= current.resolved; turn++ {
		if got := Replay(turn); !strings.Contains(got, `"matches":true`) {
			t.Fatalf("turn %d: %s", turn, got)
		}
		fights += current.log[current.find(turn)].fights
	}
	if fights == 0 {
		t.Fatal("no fights in 25 turns")
	}
}

func TestACrankInSmallStepsGivesTheSameResult(cur realm, t *testing.T) {
	fresh(cur, 10)
	a, b := join(cur, t, alice), join(cur, t, bob)
	orders := []string{
		"R:" + strconv.Itoa(keep(a)) + ":0:3",
		"R:" + strconv.Itoa(keep(b)) + ":2:3",
	}
	for p, addr := range []address{alice, bob} {
		play(cur, addr, 1, Commitment(1, p+1, orders[p], "saltsalt"), "", "")
	}
	nextEpoch()
	for p, addr := range []address{alice, bob} {
		play(cur, addr, 2, "", orders[p], "saltsalt")
	}
	nextEpoch()
	if got := Crank(cross(cur), 1); got != "turn 1: more to do" {
		t.Fatalf("crank: %q", got)
	}
	panics(t, "being resolved", func() { join(cur, t, carol) })
	if !strings.Contains(Render(""), "Turn 1 is being resolved") {
		t.Fatal(Render(""))
	}
	for Crank(cross(cur), 1) != "turn 1 resolved" {
	}
	if !strings.Contains(Replay(1), `"matches":true`) {
		t.Fatal(Replay(1))
	}
	join(cur, t, carol)
}

func TestTheSeasonRollsOver(cur realm, t *testing.T) {
	fresh(cur, 3)
	number := current.number
	join(cur, t, alice)
	for i := 0; i < 5; i++ {
		nextEpoch()
	}
	panics(t, "no more orders", func() { join(cur, t, bob) })
	crankAll(cur)
	if current.number != number+1 || len(current.seats) != 0 {
		t.Fatalf("season %d with %d players", current.number, len(current.seats))
	}
	last := past[len(past)-1]
	if last.winner != alice || last.turns != 3 {
		t.Fatalf("result %+v", last)
	}
	if !strings.Contains(Render(""), "Season "+strconv.Itoa(number)+": 3 turns, 1 player, won by") {
		t.Fatal(Render(""))
	}
}

func TestOnlyTheAdminStartsASeason(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "admin only", func() { NewSeason(cross(cur), 60, 10) })
}

func TestCrankLimits(cur realm, t *testing.T) {
	panics(t, "limit must be", func() { Crank(cross(cur), 0) })
	panics(t, "limit must be", func() { Crank(cross(cur), maxStep+1) })
}

func TestPages(cur realm, t *testing.T) {
	fresh(cur, 10)
	join(cur, t, alice)
	home := Render("")
	for _, want := range []string{"# Hexhold", "data:image/svg+xml;base64,", "**Turn 1** takes orders", "Player 1"} {
		if !strings.Contains(home, want) {
			t.Fatalf("home lacks %q", want)
		}
	}
	if !strings.Contains(Render("player/1"), "| Hex | Terrain |") {
		t.Fatal(Render("player/1"))
	}
	for _, path := range []string{"nowhere", "turn/x", "turn/99", "player/9", "turn/1/1"} {
		if Render(path) == "" {
			t.Fatalf("%q renders nothing", path)
		}
	}
	page := Render("orders?player=1&orders=R:1:0:1&salt=saltsalt")
	if !strings.Contains(page, Commitment(1, 1, "R:1:0:1", "saltsalt")) || !strings.Contains(page, `exec="Play"`) {
		t.Fatal(page)
	}
	page = Render(`orders?player="><b>&orders=<i>&salt=x`)
	if strings.Contains(page, "<b>") || strings.Contains(page, "<i>") {
		t.Fatal("the helper echoed its input:\n" + page)
	}
}

func TestStatus(cur realm, t *testing.T) {
	fresh(cur, 10)
	join(cur, t, alice)
	got := Status()
	for _, want := range []string{`"turns":10`, `"open":1`, `"address":"` + alice.String() + `"`, `"shield":6`} {
		if !strings.Contains(got, want) {
			t.Fatalf("status lacks %s: %s", want, got)
		}
	}
	if len(State()) != 2*len(current.world.Bytes()) {
		t.Fatal("state is not the world's bytes")
	}
}
