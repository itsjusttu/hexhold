package engine

import "testing"

// besieged gives player 2 a keep at mid, protected until the given epoch, next
// to a large army of player 1.
func besieged(t *testing.T, until int) *World {
	w := flat(t, 3)
	put(w, left, 1, Units{200, 0, 0})
	put(w, mid, 2, Units{10, 0, 0})
	w.setBuilding(mid, Keep)
	w.put32(w.playerOff(2)+offUntil, until)
	return w
}

const assault = "M:16:17:200:0:0"

func TestShieldedKeepCannotBeAttacked(t *testing.T) {
	w := besieged(t, 3)
	for epoch := 1; epoch <= 3; epoch++ {
		events := play(t, w, assault)
		if e := must(t, events, EvRejected); e.Reason != "the keep is under a newcomer shield" {
			t.Fatalf("epoch %d: %q", epoch, e.Reason)
		}
		expect(t, w, left, 1, Units{200, 0, 0})
		expect(t, w, mid, 2, Units{10, 0, 0})
		if w.Tile(mid).Building != Keep {
			t.Fatal("the keep is gone")
		}
	}
	if got := w.Player(2).Shield; got != 0 {
		t.Fatalf("shield left = %d", got)
	}
	play(t, w, assault)
	if w.Tile(mid).Owner != 1 {
		t.Fatal("the keep still stands after the shield ran out")
	}
}

func TestShieldCountsDown(t *testing.T) {
	w := besieged(t, 3)
	for _, want := range []int{3, 2, 1, 0, 0} {
		if got := w.Player(2).Shield; got != want {
			t.Fatalf("epoch %d: shield = %d, want %d", w.Epoch(), got, want)
		}
		play(t, w)
	}
}

func TestShieldProtectsAnEmptyKeep(t *testing.T) {
	w := besieged(t, 5)
	w.setUnits(mid, Units{})
	must(t, play(t, w, assault), EvRejected)
	if w.Tile(mid).Owner != 2 {
		t.Fatal("walked into a shielded keep")
	}
}

// Only the keep is protected: the rest of a newcomer's land can be taken.
func TestShieldCoversOnlyTheKeep(t *testing.T) {
	w := besieged(t, 5)
	put(w, core, 2, Units{})
	put(w, mid, 1, Units{3, 0, 0})
	w.setOwner(mid, 1)
	play(t, w, "M:17:18:3:0:0")
	if w.Tile(core).Owner != 1 {
		t.Fatal("an ordinary hex of a shielded player was protected")
	}
}

func TestAttackingAnotherPlayerEndsTheShield(t *testing.T) {
	// The newcomer is player 2. Both neighbours of the keep belong to others,
	// one listed before the newcomer and one after, and both strike the keep in
	// the same epoch as the newcomer's own attack.
	for _, attacker := range []int{1, 3} {
		w := besieged(t, 9)
		w.setOwner(left, attacker)
		w.setUnits(left, Units{200, 0, 0})
		put(w, core, 3, Units{1, 0, 0})
		orders := []string{"", "M:17:18:2:0:0", ""}
		orders[attacker-1] = assault
		events := play(t, w, orders...)
		if e := must(t, events, EvShieldEnded); e.Player != 2 {
			t.Fatalf("shield ended for %d", e.Player)
		}
		if _, refused := find(events, EvRejected); refused {
			t.Fatalf("attacker %d was refused: the shield must drop first", attacker)
		}
		if w.Tile(mid).Owner != attacker || w.Player(2).Shield != 0 {
			t.Fatalf("attacker %d: keep owner %d, shield %d", attacker, w.Tile(mid).Owner, w.Player(2).Shield)
		}
	}
}

func TestAFailedAttackStillEndsTheShield(t *testing.T) {
	w := besieged(t, 9)
	events := play(t, w, "", "M:17:16:999:0:0") // more units than there are
	must(t, events, EvShieldEnded)
	must(t, events, EvRejected)
	if w.Player(2).Shield != 0 {
		t.Fatal("still shielded")
	}
}

func TestPeacefulOrdersKeepTheShield(t *testing.T) {
	w := besieged(t, 9)
	put(w, core, 2, Units{})
	w.setUnits(east, Units{1, 0, 0}) // neutral guards
	w.setUnits(mid, Units{30, 0, 0})
	for _, order := range []string{
		"M:17:18:5:0:0", // onto an own hex
		"M:18:19:5:0:0", // against neutral guards
		"R:17:0:1",      // recruiting
		"B:18:2",        // building
		"M:17:19:1:0:0", // not a neighbour
		"M:16:17:1:0:0", // from a hex that is not theirs
	} {
		events := play(t, w, "", order)
		if _, ended := find(events, EvShieldEnded); ended {
			t.Fatalf("%q ended the shield", order)
		}
	}
	if w.Player(2).Shield == 0 {
		t.Fatal("the shield is gone")
	}
}

func TestNewcomerCanReinforceTheirOwnKeep(t *testing.T) {
	w := besieged(t, 9)
	put(w, core, 2, Units{5, 0, 0})
	events := play(t, w, "", "M:18:17:5:0:0")
	if _, refused := find(events, EvRejected); refused {
		t.Fatal("a newcomer was kept out of their own keep")
	}
	expect(t, w, mid, 2, Units{15, 0, 0})
}

func shieldedWorld(t *testing.T, shield int) *World {
	w, err := New(Config{Radius: 4, MaxPlayers: 16, Seed: []byte("shield"), Shield: shield}, NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	return w
}

// keepOf returns player p's keep and a passable neighbour of it.
func keepOf(t *testing.T, w *World, p int) (keep, beside int) {
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == p && tile.Building == Keep {
			for d := 0; d < NumDirs; d++ {
				if n := w.Neighbor(i, d); n >= 0 && w.Tile(n).Terrain != Mountain && w.Tile(n).Terrain != Crown {
					return i, n
				}
			}
		}
	}
	t.Fatalf("player %d has no keep", p)
	return 0, 0
}

// The case the shield exists for: someone joins a full map mid-season, with
// one hex and a large enemy next door.
func TestNewcomerOnAFullMapSurvives(t *testing.T) {
	w := shieldedWorld(t, 6)
	first := join(t, w)
	w.Resolve(Turn{Epoch: 50, Seed: []byte("s")})
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == 0 && tile.Terrain != Mountain {
			w.setUnits(i, Units{})
			w.setOwner(i, first)
		}
	}
	late := join(t, w)
	if w.Player(late).Tiles != 1 || w.Player(late).Shield != 6 {
		t.Fatalf("newcomer = %v", w.Player(late))
	}
	keep, beside := keepOf(t, w, late)
	for epoch := 51; epoch <= 57; epoch++ {
		w.setUnits(beside, Units{500, 0, 0})
		order := Order{Kind: OrderMarch, Tile: beside, To: keep, Units: Units{500, 0, 0}}
		if _, err := w.Resolve(Turn{Epoch: epoch, Seed: []byte("s"), Orders: []PlayerOrders{{first, []Order{order}}}}); err != nil {
			t.Fatal(err.Error())
		}
		checkTotals(t, w)
		if survives := w.Tile(keep).Owner == late; survives != (epoch <= 56) {
			t.Fatalf("epoch %d: newcomer holds the keep = %v", epoch, survives)
		}
	}
}

func TestShieldOffByDefault(t *testing.T) {
	w := shieldedWorld(t, 0)
	if p := join(t, w); w.Player(p).Shield != 0 {
		t.Fatalf("shield = %d", w.Player(p).Shield)
	}
}

func TestRespawnIsShieldedAndTheShieldIsSaved(t *testing.T) {
	w := shieldedWorld(t, 6)
	a, b := join(t, w), join(t, w)
	w.Resolve(Turn{Epoch: 20, Seed: []byte("s")})
	if w.Player(a).Shield != 0 {
		t.Fatal("the first shield should have run out")
	}
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Owner == a {
			w.setUnits(i, Units{})
			w.setOwner(i, b)
		}
	}
	if err := w.Respawn(a); err != nil {
		t.Fatal(err.Error())
	}
	loaded, err := Load(w.Bytes(), w.Rules())
	if err != nil {
		t.Fatal(err.Error())
	}
	if got := loaded.Player(a).Shield; got != 6 {
		t.Fatalf("shield after respawn = %d", got)
	}
}
