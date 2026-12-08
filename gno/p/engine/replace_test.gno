package engine

import "testing"

func TestReplaceGivesTheSeatAFreshStart(t *testing.T) {
	w, err := New(Config{Radius: 5, MaxPlayers: 4, Seed: []byte("seat"), Shield: 6}, NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	a, b := join(t, w), join(t, w)
	w.Resolve(Turn{Epoch: 10, Seed: []byte("s")})
	var old []int
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Owner == b {
			old = append(old, i)
		}
	}
	farm := old[0]
	if w.Tile(farm).Building == Keep {
		farm = old[1]
	}
	w.setBuilding(farm, Farm)
	w.setUnits(farm, Units{40, 0, 0})
	keeper := w.Player(a)

	if err := w.Replace(b, [NumClasses]int{0, 1, 2}); err != nil {
		t.Fatal(err.Error())
	}
	checkTotals(t, w)
	for _, i := range old {
		tile := w.Tile(i)
		if tile.Owner == b {
			continue // the new keep may stand on old ground
		}
		if tile.Owner != 0 || tile.Units.Total() != 0 || tile.Building == Keep {
			t.Fatalf("hex %d after the old player left: %v", i, tile)
		}
	}
	if w.Tile(farm).Owner == 0 && w.Tile(farm).Building != Farm {
		t.Fatal("the farm was torn down")
	}
	pl := w.Player(b)
	if pl.Gold != StartGold || pl.Score != 0 || pl.Shield != 6 || pl.Tiles == 0 {
		t.Fatalf("new player = %v", pl)
	}
	keeps := 0
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == b && tile.Building == Keep {
			keeps++
		}
	}
	if keeps != 1 {
		t.Fatalf("%d keeps", keeps)
	}
	if got := w.Player(a); got.Gold != keeper.Gold || got.Tiles != keeper.Tiles {
		t.Fatalf("the other player changed: %v -> %v", keeper, got)
	}
}

func TestReplaceAPlayerWithNoLand(t *testing.T) {
	w := newWorld(t, 4, 4, "landless")
	a, b := join(t, w), join(t, w)
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Owner == b {
			w.setUnits(i, Units{})
			w.setOwner(i, a)
		}
	}
	if err := w.Replace(b, [NumClasses]int{0, 1, 2}); err != nil {
		t.Fatal(err.Error())
	}
	if w.Player(b).Tiles == 0 {
		t.Fatal("no new keep")
	}
	checkTotals(t, w)
}

func TestReplaceRefuses(t *testing.T) {
	w := newWorld(t, 4, 4, "refuse")
	p := join(t, w)
	if err := w.Replace(p+1, [NumClasses]int{0, 1, 2}); err == nil {
		t.Fatal("replaced an empty seat")
	}
	if err := w.Replace(p, [NumClasses]int{1, 1, 2}); err == nil {
		t.Fatal("accepted a bad loadout")
	}
	r, err := w.Begin(Turn{Epoch: 1})
	if err != nil {
		t.Fatal(err.Error())
	}
	if err := w.Replace(p, [NumClasses]int{0, 1, 2}); err == nil {
		t.Fatal("replaced during a resolution")
	}
	w.Step(r, 64)
	if err := w.Replace(p, [NumClasses]int{0, 1, 2}); err != nil {
		t.Fatal(err.Error())
	}
}
