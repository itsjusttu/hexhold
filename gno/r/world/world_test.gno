package world

import (
	"crypto/bech32"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/bot/v2"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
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

// fresh starts a season of short epochs with no house bots; test blocks are 5
// seconds apart.
func fresh(cur realm, turns int) { freshWithBots(cur, turns, 0) }

func freshWithBots(cur realm, turns, bots int) {
	testing.SetRealm(testing.NewUserRealm(admin))
	NewSeason(cross(cur), epochSeconds, turns, bots)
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

// Deploying builds nothing: the first crank starts season 1, so the package
// approval stays cheap. This test must come first, while no season exists.
func TestTheFirstCrankStartsTheFirstSeason(cur realm, t *testing.T) {
	if current != nil {
		t.Fatal("a season exists before the first crank")
	}
	if got := Status(); !strings.Contains(got, `"starting":true`) {
		t.Fatalf("Status before the first season: %s", got)
	}
	if got := Render(""); !strings.Contains(got, "first season starts") {
		t.Fatalf("Render before the first season: %s", got)
	}
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "starts with the first Crank", func() { Join(cross(cur)) })

	if got := Crank(cross(cur), 1); got != "season 1 has begun" {
		t.Fatalf("first crank: %q", got)
	}
	if current.number != 1 || len(current.seats) != defaultBots || current.length != defaultEpoch {
		t.Fatalf("season %d with %d seats and %d-second epochs", current.number, len(current.seats), current.length)
	}
	if got := Crank(cross(cur), 1); got != "nothing to do" {
		t.Fatalf("second crank: %q", got)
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
	_, _, events, err := current.replay(current.find(1))
	if err != nil {
		t.Fatal(err)
	}
	lost := map[int]int{}
	for _, ev := range events {
		if ev.Kind == engine.EvForfeit {
			lost[ev.Player] += ev.Gold
		}
	}
	if lost[a] == 0 || lost[b] != 0 || len(lost) != 1 {
		t.Fatalf("gold lost by player: %v; only alice (%d) should lose any", lost, a)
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

	kept := len(past)
	fresh(cur, 3) // ends a season in which nothing was resolved
	if len(past) != kept {
		t.Fatal("an empty season was kept")
	}
}

// NewSeason is the realm's only admin function.
func TestOnlyTheAdminStartsASeason(cur realm, t *testing.T) {
	fresh(cur, 10)
	number := current.number
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "admin only", func() { NewSeason(cross(cur), 60, 10, 0) })
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/someone/proxy"))
	panics(t, "admin only", func() { NewSeason(cross(cur), 60, 10, 0) })
	if current.number != number {
		t.Fatal("a stranger started a season")
	}
	testing.SetRealm(testing.NewUserRealm(admin))
	panics(t, "bad season settings", func() { NewSeason(cross(cur), 60, 10, maxHouseBots+1) })
	NewSeason(cross(cur), 60, 10, 2)
	if current.number != number+1 || len(current.seats) != 2 {
		t.Fatalf("season %d with %d seats", current.number, len(current.seats))
	}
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
	for _, query := range []string{
		`player="><b>&orders=<i>&salt=x`,
		`player=1&salt=saltsalt&rhex=<i>&rcount=1&orders=R:1:0:1<b>`,
		`player=1&salt="><b>&last=<i>&lastsalt="><b>`,
	} {
		if page := Render("orders?" + query); strings.Contains(page, "<b>") || strings.Contains(page, "<i>") {
			t.Fatal("the helper echoed its input:\n" + page)
		}
	}
}

// The helper builds orders from form rows, seals them, and links to the
// reveal.
func TestTheOrderHelper(cur realm, t *testing.T) {
	fresh(cur, 10)
	p := join(cur, t, alice)
	k := strconv.Itoa(keep(p))
	next := -1
	for d := 0; next < 0; d++ {
		next = current.world.Neighbor(keep(p), d)
	}
	to := strconv.Itoa(next)
	page := Render("orders?player=1&salt=saltsalt&rhex=" + k + "&rcount=5&recruit_unit=archers&bhex=" + k + "&building=barracks" +
		"&m1from=" + k + "&m1to=" + to + "&m1count=3&march_1_unit=spearmen&m2from=&m2to=&m2count=")
	want := "R:" + k + ":2:5;B:" + k + ":4;M:" + k + ":" + to + ":3:0:0"
	for _, s := range []string{
		"Recruit 5 archers at hex " + k + ".",
		"Build a Barracks at hex " + k + ".",
		"March 3 spearmen from hex " + k + " to hex " + to + ".",
		"`" + want + "`",
		Commitment(1, p, want, "saltsalt"),
		":orders?player=1&last=" + url.QueryEscape(want) + "&lastsalt=saltsalt",
	} {
		if !strings.Contains(page, s) {
			t.Fatalf("the helper lacks %q:\n%s", s, page)
		}
	}
	for query, problem := range map[string]string{
		"player=1&salt=saltsalt&rhex=" + k:           "Recruit: give a hex and how many.",
		"player=1&salt=saltsalt&m2from=1&m2to=2":     "March 2: give",
		"player=1&salt=saltsalt&bhex=999":            "Hex 999 is not on the map",
		"player=1&rhex=" + k + "&rcount=1":           "The salt must be",
		"player=1&salt=salt&rhex=" + k + "&rcount=1": "The salt must be",
		"player=7&salt=saltsalt":                     "Give your player number",
		"player=1&salt=saltsalt&rhex=1&rcount=1&bhex=1&orders=" + url.QueryEscape(strings.Repeat("R:1:0:1;", 6)+"R:1:0:1"): "at most 8",
		"player=1&last=R:1:0:1&lastsalt=x": "Last turn's salt",
	} {
		if page := Render("orders?" + query); !strings.Contains(page, problem) {
			t.Fatalf("%s: the helper does not say %q:\n%s", query, problem, page)
		}
	}
	reveal := Render("orders?player=1&last=" + url.QueryEscape(want) + "&lastsalt=saltsalt")
	if !strings.Contains(reveal, `name="orders" value="`+want+`"`) || !strings.Contains(reveal, `name="salt" value="saltsalt"`) {
		t.Fatal(reveal)
	}
}

func TestStatus(cur realm, t *testing.T) {
	fresh(cur, 10)
	join(cur, t, alice)
	got := Status()
	for _, want := range []string{`"turns":10`, `"open":1`, `"bot":false,"address":"` + alice.String() + `"`, `"shield":6`} {
		if !strings.Contains(got, want) {
			t.Fatalf("status lacks %s: %s", want, got)
		}
	}
	if len(State()) != 2*len(current.world.Bytes()) {
		t.Fatal("state is not the world's bytes")
	}
}

// House bots play from the first turn, decide one turn ahead, and their
// turns replay like everyone else's.
func TestHouseBotsPlay(cur realm, t *testing.T) {
	freshWithBots(cur, 20, 3)
	if p := join(cur, t, alice); p != 4 {
		t.Fatalf("alice is player %d", p)
	}
	start := current.world.Player(1).Tiles
	for turn := 1; turn <= 12; turn++ {
		nextEpoch()
		crankAll(cur)
	}
	if current.resolved != 11 {
		t.Fatalf("resolved %d turns", current.resolved)
	}
	if got := current.world.Player(1).Tiles; got <= start {
		t.Fatalf("bot 1 holds %d hexes, started with %d", got, start)
	}
	first := current.log[current.find(1)]
	if !strings.Contains(first.orders, "1=") || strings.Contains(first.orders, "4=") {
		t.Fatalf("turn 1 orders:\n%s", first.orders)
	}
	if current.botTurn != 12 {
		t.Fatalf("bots have decided turn %d", current.botTurn)
	}
	for turn := 1; turn <= current.resolved; turn++ {
		if got := Replay(turn); !strings.Contains(got, `"matches":true`) {
			t.Fatalf("turn %d: %s", turn, got)
		}
	}
	if !strings.Contains(Render(""), "House bot 1") || !strings.Contains(Render("player/2"), "A house bot.") {
		t.Fatal(Render(""))
	}
}

func fill(cur realm, t *testing.T, from, to int) {
	for i := from; i <= to; i++ {
		join(cur, t, user("p"+strconv.Itoa(i)))
	}
}

// A judge can always join: in a full world a newcomer takes the seat of the
// weakest house bot.
func TestANewcomerTakesABotSeat(cur realm, t *testing.T) {
	freshWithBots(cur, 20, 2)
	fill(cur, t, 3, mapConfig.MaxPlayers)
	nextEpoch()
	nextEpoch()
	crankAll(cur) // the bots spread out a little
	nextEpoch()
	crankAll(cur)
	weakest := 1
	if current.world.Player(2).Score < current.world.Player(1).Score {
		weakest = 2
	}
	var land []int
	for h := 0; h < current.world.NumTiles(); h++ {
		if current.world.Tile(h).Owner == weakest {
			land = append(land, h)
		}
	}

	if p := join(cur, t, alice); p != weakest {
		t.Fatalf("alice got seat %d, want the weakest bot %d", p, weakest)
	}
	if current.seats[weakest-1].bot() || current.seats[weakest-1].owner != alice {
		t.Fatal("the seat did not change hands")
	}
	pl := current.world.Player(weakest)
	if pl.Gold != engine.StartGold || pl.Shield != mapConfig.Shield {
		t.Fatalf("alice starts with %+v", pl)
	}
	home := keep(weakest)
	for _, h := range land {
		if current.world.Tile(h).Owner == weakest && h != home && !engine.Adjacent(current.world.Radius(), home, h) {
			t.Fatalf("hex %d of the old bot is still held", h)
		}
	}
	if p := join(cur, t, bob); p != 3-weakest {
		t.Fatalf("bob got seat %d", p)
	}
	panics(t, "every seat is taken", func() { join(cur, t, carol) })

	nextEpoch()
	nextEpoch()
	crankAll(cur)
	for turn := 1; turn <= current.resolved; turn++ {
		if got := Replay(turn); !strings.Contains(got, `"matches":true`) {
			t.Fatalf("turn %d: %s", turn, got)
		}
	}
}

// Without bots, a newcomer takes the seat of whoever has been away longest,
// once that is four hours. The old holder's sealed orders go with them.
func TestANewcomerTakesAnIdleSeat(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(admin))
	NewSeason(cross(cur), 3600, 40, 0) // hour-long epochs, so the wait spans few turns
	fill(cur, t, 1, mapConfig.MaxPlayers)
	play(cur, user("p2"), 1, Commitment(1, 2, "", "saltsalt"), "", "") // and never reveals
	panics(t, "every seat is taken", func() { join(cur, t, alice) })

	testing.SkipHeights(idleSeconds/5 - 12) // a minute short of four hours
	for i := 1; i <= mapConfig.MaxPlayers; i++ {
		if i != 2 {
			play(cur, user("p"+strconv.Itoa(i)), current.epoch(), "", "", "")
		}
	}
	panics(t, "every seat is taken", func() { join(cur, t, alice) })
	testing.SkipHeights(12)
	if p := join(cur, t, alice); p != 2 {
		t.Fatalf("alice got seat %d, want the idle seat 2", p)
	}
	panics(t, "every seat is taken", func() { join(cur, t, bob) })
	crankAll(cur)
	if f := current.log[current.find(1)].forfeits; f != "" {
		t.Fatalf("alice inherited a forfeit: %q", f)
	}
	for turn := 1; turn <= current.resolved; turn++ {
		if got := Replay(turn); !strings.Contains(got, `"matches":true`) {
			t.Fatalf("turn %d: %s", turn, got)
		}
	}
}
