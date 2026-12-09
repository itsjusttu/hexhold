package world

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
)

func TestPluginsStayWithinTheBudget(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "only a realm", func() { RegisterUnit(cross(cur), "Sneak", 0, 6, 16, 11) })

	testing.SetRealm(testing.NewCodeRealm("gno.land/r/test/plugin"))
	panics(t, "over budget", func() { RegisterUnit(cross(cur), "Giant", 1, 30, 30, 20) })
	panics(t, "over budget", func() { RegisterBuilding(cross(cur), "Palace", 100, 50, 6, false) })
	panics(t, "already called", func() { RegisterUnit(cross(cur), "rider", 1, 20, 12, 16) })
	RegisterUnit(cross(cur), "Scout", 1, 10, 10, 10)
	RegisterUnit(cross(cur), "Slinger", 2, 10, 10, 10)
	RegisterUnit(cross(cur), "Militia", 0, 5, 15, 10)
	RegisterBuilding(cross(cur), "Granary", 60, 0, 6, false)
	panics(t, "at most 4", func() { RegisterUnit(cross(cur), "Fifth", 2, 10, 10, 10) })

	if !strings.Contains(Rules(), `"name":"Scout","class":1,"attack":10,"defense":10,"cost":10,"plugin":"gno.land/r/test/plugin"`) {
		t.Fatal(Rules())
	}
	page := Render("plugins")
	for _, want := range []string{"| Scout | rider | 10 | 10 | 10 | 20 of 20 | [test/plugin](/r/test/plugin) |", "| Granary | 60 | +0% | 6 | no | 60 of 60 |", "| Farm |"} {
		if !strings.Contains(page, want) {
			t.Fatalf("the plugins page lacks %q:\n%s", want, page)
		}
	}
}

// A player joins with an added unit type and builds an added building; the
// turn still replays from its stored inputs.
func TestPlayersUseAddedTypes(cur realm, t *testing.T) {
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/test/fort"))
	pike := RegisterUnit(cross(cur), "Halberdier", 0, 7, 15, 11)
	fort := RegisterBuilding(cross(cur), "Stockade", 60, 20, 4, false)

	fresh(cur, 10)
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "not a rider type", func() { JoinWith(cross(cur), pike, pike, 2) })
	p := JoinWith(cross(cur), pike, 1, 2)
	if got := current.world.Player(p).Loadout; got != [engine.NumClasses]int{pike, 1, 2} {
		t.Fatalf("loadout %v", got)
	}
	site := -1
	w := current.world
	for i := 0; i < w.NumTiles() && site < 0; i++ {
		if w.Tile(i).Owner == p && w.Tile(i).Building == engine.NoBuilding {
			site = i
		}
	}
	spears := w.Tile(keep(p)).Units[engine.Spear]
	orders := "B:" + strconv.Itoa(site) + ":" + strconv.Itoa(fort) + ";R:" + strconv.Itoa(keep(p)) + ":0:2"
	play(cur, alice, 1, Commitment(1, p, orders, "saltsalt"), "", "")
	nextEpoch()
	play(cur, alice, 2, "", orders, "saltsalt")
	nextEpoch()
	crankAll(cur)

	if got := current.world.Tile(site).Building; got != fort {
		t.Fatalf("hex %d has building %d, want %d", site, got, fort)
	}
	if got := current.world.Tile(keep(p)).Units[engine.Spear]; got != spears+2 {
		t.Fatalf("%d halberdiers, want %d", got, spears+2)
	}
	for _, want := range []string{`"matches":true`, `"B:` + strconv.Itoa(site) + `:` + strconv.Itoa(fort)} {
		if got := Replay(1); !strings.Contains(got, want) {
			t.Fatalf("Replay(1) lacks %s: %s", want, got)
		}
	}
	if !strings.Contains(Render("turn/1"), "built a Stockade") {
		t.Fatal(Render("turn/1"))
	}
}
