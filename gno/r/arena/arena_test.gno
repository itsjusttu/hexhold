package arena

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/view/v1"
)

// autoplay finishes a battle the way ?auto=1 does.
func autoplay(t *testing.T, seed string) *game {
	g, err := newGame(seed)
	if err != nil {
		t.Fatal(err.Error())
	}
	for !g.over() {
		if err := g.step(g.suggest()); err != nil {
			t.Fatal(err.Error())
		}
	}
	return g
}

func keepOf(w *engine.World, p int) int {
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == p && tile.Building == engine.Keep {
			return i
		}
	}
	return -1
}

func TestABattleIsItsInputs(t *testing.T) {
	g := autoplay(t, "same")
	again, err := replay("same", splitMoves(joinMoves(g.moves)))
	if err != nil {
		t.Fatal(err.Error())
	}
	if again.world.Hash() != g.world.Hash() {
		t.Fatal("the same inputs gave two results")
	}
	other, _ := newGame("other")
	first, _ := newGame("same")
	if other.world.Hash() == first.world.Hash() {
		t.Fatal("two seeds drew the same map")
	}
}

// A judge who lets the bot play sees fights, and the battle ends.
func TestABotBattleHasFights(t *testing.T) {
	for _, seed := range []string{"a", "b", "c", "d"} {
		g, _ := newGame(seed)
		fights := 0
		for !g.over() {
			g.step(g.suggest())
			for _, ev := range g.events {
				if view.IsFight(ev) {
					fights++
				}
			}
		}
		if fights == 0 {
			t.Fatalf("seed %s: %d turns and no fight", seed, len(g.moves))
		}
	}
	page := Render("play/a?auto=1")
	for _, want := range []string{"## Result", "Turn by turn:", `exec="Record"`, "### Fight 1"} {
		if !strings.Contains(page, want) {
			t.Fatalf("auto page lacks %q:\n%s", want, page)
		}
	}
}

func TestTheFormPlaysATurn(t *testing.T) {
	g, _ := newGame("form")
	k := strconv.Itoa(keepOf(g.world, you))
	page := Render("play/form?rhex=" + k + "&rcount=2&recruit_unit=spearmen&bhex=&orders=")
	for _, want := range []string{"# Arena · turn 1 of 12", "You recruited 2 spearmen at hex " + k,
		`<gno-form path="play/form/R:` + k + `:0:2">`} {
		if !strings.Contains(page, want) {
			t.Fatalf("page lacks %q:\n%s", want, page)
		}
	}
	page = Render("play/form/R:" + k + ":0:2?orders=&m1from=" + k)
	if !strings.Contains(page, "March 1: give") || !strings.Contains(page, "turn 1 of 12") {
		t.Fatal(page)
	}
	if page := Render("play/form/-_-?suggest=1"); !strings.Contains(page, "turn 2 of 12") || !strings.Contains(page, `name="orders" description`) {
		t.Fatal(page)
	}
}

func TestBadInputIsRefused(t *testing.T) {
	for _, path := range []string{"play/BAD", "play/x/<b>", "play/x/" + strings.Repeat("-_", turns) + "-", `play/x?orders=<i>&rhex="><b>`} {
		page := Render(path)
		if strings.Contains(page, "<b>") || strings.Contains(page, "<i>") || !strings.Contains(page, "**") {
			t.Fatalf("%s:\n%s", path, page)
		}
	}
}

func TestRecord(cur realm, t *testing.T) {
	alice := address("g1v9kxjcm9ta047h6lta047h6lta047h6l2zpxh0")
	testing.SetRealm(testing.NewUserRealm(alice))
	r := revive(func() { Record(cross(cur), "rec", "-_-") })
	if r == nil || !strings.Contains(r.(string), "not over") {
		t.Fatalf("an unfinished battle was recorded: %v", r)
	}
	g := autoplay(t, "rec")
	id := Record(cross(cur), "rec", joinMoves(g.moves))
	if id != len(records) || records[id-1].player != alice || records[id-1].hash != g.world.Hash() {
		t.Fatalf("record %+v", records[id-1])
	}
	if page := Render(""); !strings.Contains(page, "[Battle #"+strconv.Itoa(id)+"]") {
		t.Fatal(page)
	}
	page := Render("game/" + strconv.Itoa(id))
	if !strings.Contains(page, "# Battle #"+strconv.Itoa(id)) || strings.Contains(page, "<gno-form") {
		t.Fatal(page)
	}
	if page := Render("game/" + strconv.Itoa(id) + "/2"); !strings.Contains(page, "turn 2 of") || !strings.Contains(page, "Turn 3 →") {
		t.Fatal(page)
	}
}

func TestTodaysBattleIsShared(t *testing.T) {
	if daily(0) != "day-19700101" || daily(86400*365) != "day-19710101" {
		t.Fatal(daily(0))
	}
	if !strings.Contains(Render(""), ":play/day-") {
		t.Fatal(Render(""))
	}
}

func TestSimulate(t *testing.T) {
	got := Simulate("sim", "")
	for _, want := range []string{`"turn":0`, `"over":false`, `"suggest":"`, `"after":"`} {
		if !strings.Contains(got, want) {
			t.Fatalf("lacks %s: %s", want, got)
		}
	}
	got = Simulate("sim", "-")
	if !strings.Contains(got, `"turn":1`) || !strings.Contains(got, `"before":"`) || !strings.Contains(got, `"events":[{`) {
		t.Fatal(got)
	}
	if got := Simulate("SIM", ""); !strings.Contains(got, `"error"`) {
		t.Fatal(got)
	}
}
