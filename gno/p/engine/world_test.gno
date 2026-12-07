package engine

import (
	"strconv"
	"testing"
)

var basic = [NumClasses]int{Spear, Rider, Archer}

func newWorld(t *testing.T, radius, maxPlayers int, seed string) *World {
	w, err := New(Config{Radius: radius, MaxPlayers: maxPlayers, Seed: []byte(seed)}, NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	return w
}

func join(t *testing.T, w *World) int {
	p, err := w.AddPlayer(basic)
	if err != nil {
		t.Fatal(err.Error())
	}
	return p
}

// checkTotals recomputes every player's totals from the hexes.
func checkTotals(t *testing.T, w *World) {
	income := make([]int, w.NumPlayers()+1)
	points := make([]int, w.NumPlayers()+1)
	tiles := make([]int, w.NumPlayers()+1)
	for i := 0; i < w.NumTiles(); i++ {
		tile := w.Tile(i)
		if tile.Terrain == Mountain && (tile.Owner != 0 || tile.Units.Total() != 0) {
			t.Fatalf("epoch %d: mountain %d is occupied", w.Epoch(), i)
		}
		if tile.Owner > w.NumPlayers() {
			t.Fatalf("epoch %d: hex %d has unknown owner %d", w.Epoch(), i, tile.Owner)
		}
		in, pt := w.yield(i)
		income[tile.Owner] += in
		points[tile.Owner] += pt
		tiles[tile.Owner]++
	}
	for p := 1; p <= w.NumPlayers(); p++ {
		pl := w.Player(p)
		if pl.Income != income[p] || pl.Points != points[p] || pl.Tiles != tiles[p] || pl.Upkeep > pl.Income {
			t.Fatalf("epoch %d: player %d has totals %d/%d/%d, hexes say %d/%d/%d",
				w.Epoch(), p, pl.Income, pl.Points, pl.Tiles, income[p], points[p], tiles[p])
		}
	}
}

func TestNewRejectsBadConfig(t *testing.T) {
	for _, cfg := range []Config{
		{Radius: 1, MaxPlayers: 2},
		{Radius: MaxRadius + 1, MaxPlayers: 2},
		{Radius: 3, MaxPlayers: 1},
		{Radius: 3, MaxPlayers: MaxPlayers + 1},
		{Radius: 3, MaxPlayers: 2, Upkeep: 256},
		{Radius: 3, MaxPlayers: 2, FreeHexes: -1},
		{Radius: 3, MaxPlayers: 2, Shield: 256},
	} {
		if _, err := New(cfg, NewRuleset()); err == nil {
			t.Errorf("New accepted %v", cfg)
		}
	}
}

func TestSameSeedSameWorld(t *testing.T) {
	a := newWorld(t, 5, 8, "alpha")
	b := newWorld(t, 5, 8, "alpha")
	c := newWorld(t, 5, 8, "beta")
	if a.Hash() != b.Hash() {
		t.Fatal("the same seed gave different worlds")
	}
	if a.Hash() == c.Hash() {
		t.Fatal("different seeds gave the same world")
	}
}

func TestMapsAreFairAndConnected(t *testing.T) {
	for _, radius := range []int{2, 3, 6} {
		for s := 0; s < 40; s++ {
			w := newWorld(t, radius, 6, "map"+strconv.Itoa(s))
			where := "radius " + strconv.Itoa(radius) + " seed " + strconv.Itoa(s)
			gold, passable := 0, 0
			for i := 0; i < w.NumTiles(); i++ {
				tile := w.Tile(i)
				twin := w.Tile(w.rotate(i))
				if tile.Terrain != twin.Terrain || tile.Units != twin.Units {
					t.Fatalf("%s: hex %d is not symmetric", where, i)
				}
				if tile.Terrain == Gold {
					gold++
					if tile.Units.Total() != goldGuard {
						t.Fatalf("%s: gold hex %d is unguarded", where, i)
					}
				}
				if tile.Terrain != Mountain {
					passable++
					continue
				}
				for d := 0; d < NumDirs; d++ {
					if n := Neighbor(radius, i, d); n >= 0 && w.Tile(n).Terrain == Mountain {
						t.Fatalf("%s: mountains %d and %d touch", where, i, n)
					}
				}
			}
			centre := Index(radius, 0, 0)
			if w.Tile(centre).Terrain != Crown {
				t.Fatalf("%s: no crown at the centre", where)
			}
			if gold == 0 {
				t.Fatalf("%s: no gold", where)
			}
			if n := reachable(w, centre); n != passable {
				t.Fatalf("%s: only %d of %d passable hexes are reachable", where, n, passable)
			}
		}
	}
}

func reachable(w *World, start int) int {
	seen := make([]bool, w.NumTiles())
	seen[start] = true
	queue := []int{start}
	for i := 0; i < len(queue); i++ {
		for d := 0; d < NumDirs; d++ {
			n := Neighbor(w.Radius(), queue[i], d)
			if n >= 0 && !seen[n] && w.Tile(n).Terrain != Mountain {
				seen[n] = true
				queue = append(queue, n)
			}
		}
	}
	return len(queue)
}

func TestLoadRoundTrip(t *testing.T) {
	w := newWorld(t, 4, 6, "load")
	join(t, w)
	got, err := Load(w.Bytes(), w.Rules())
	if err != nil {
		t.Fatal(err.Error())
	}
	if got.Hash() != w.Hash() || got.NumPlayers() != 1 || got.Radius() != 4 {
		t.Fatal("the loaded world differs")
	}
	data := w.Bytes()
	data[0] = 99
	if _, err := Load(data, w.Rules()); err == nil {
		t.Error("loaded another version")
	}
	if _, err := Load(w.Bytes()[:100], w.Rules()); err == nil {
		t.Error("loaded a truncated world")
	}
	if _, err := Load(nil, w.Rules()); err == nil {
		t.Error("loaded nothing")
	}
}

func TestBytesAndLoadCopy(t *testing.T) {
	w := newWorld(t, 3, 4, "copy")
	hash := w.Hash()
	data := w.Bytes()
	other, _ := Load(data, w.Rules())
	data[len(data)-1] ^= 1
	if w.Hash() != hash || other.Hash() != hash {
		t.Fatal("a world shares memory with its caller")
	}
}

func TestPlayersGetSeparateKeeps(t *testing.T) {
	w := newWorld(t, 6, 8, "spawn")
	var keeps []int
	for len(keeps) < 6 {
		p := join(t, w)
		for i := 0; i < w.NumTiles(); i++ {
			if tile := w.Tile(i); tile.Building == Keep && tile.Owner == p {
				keeps = append(keeps, i)
			}
		}
		pl := w.Player(p)
		if pl.Gold != StartGold || pl.Score != 0 || pl.Tiles < 2 || pl.Income <= 0 {
			t.Fatalf("player %d starts with %v", p, pl)
		}
	}
	for i, a := range keeps {
		for _, b := range keeps[i+1:] {
			qa, ra := Coord(6, a)
			qb, rb := Coord(6, b)
			if Distance(qa, ra, qb, rb) < spawnGap {
				t.Fatalf("keeps %d and %d are too close", a, b)
			}
		}
		if got := w.Tile(a).Units; got != (Units{10, 5, 5}) {
			t.Fatalf("keep %d garrison = %v", a, got)
		}
	}
	checkTotals(t, w)
}

func TestAddPlayerLimits(t *testing.T) {
	w := newWorld(t, 4, 2, "limit")
	for _, loadout := range [][NumClasses]int{{1, 0, 2}, {0, 1, 9}, {0, 0, 2}} {
		if _, err := w.AddPlayer(loadout); err == nil {
			t.Errorf("accepted loadout %v", loadout)
		}
	}
	join(t, w)
	join(t, w)
	if _, err := w.AddPlayer(basic); err == nil {
		t.Fatal("a third player entered a world for two")
	}
}

// A season must not turn newcomers away just because the land is taken.
func TestJoiningACrowdedWorld(t *testing.T) {
	w := newWorld(t, 8, MaxPlayers, "crowd")
	for p := 0; p < 8; p++ {
		join(t, w)
	}
	w.Resolve(Turn{Epoch: 40, Seed: []byte("s")})
	// Every hex is claimed; player 1 holds the most.
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Owner == 0 && tile.Terrain != Mountain {
			w.setUnits(i, Units{})
			if i%2 == 0 {
				w.setOwner(i, 1)
			} else {
				w.setOwner(i, 2+i%7)
			}
		}
	}
	largest := w.Player(1).Tiles
	late := join(t, w)
	if got := w.Player(late); got.Tiles != 1 || got.Gold != StartGold || got.Score != 0 {
		t.Fatalf("the late player starts with %v", got)
	}
	if got := w.Player(1).Tiles; got != largest-1 {
		t.Fatalf("the keep should come out of the largest realm: %d -> %d", largest, got)
	}
	checkTotals(t, w)
}

func TestEverySeatCanBeFilled(t *testing.T) {
	w := newWorld(t, 8, MaxPlayers, "seats")
	for p := 0; p < MaxPlayers; p++ {
		join(t, w)
	}
	keeps := 0
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Building == Keep {
			keeps++
		}
	}
	if keeps != MaxPlayers {
		t.Fatalf("%d keeps for %d players", keeps, MaxPlayers)
	}
	checkTotals(t, w)
	if _, err := w.AddPlayer(basic); err == nil {
		t.Fatal("more players than seats")
	}
}

func TestGuardedHexesAreTakenLast(t *testing.T) {
	w := newWorld(t, 2, 4, "last")
	// Garrison every hex: only the last resort is left.
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Terrain != Mountain {
			w.setUnits(i, Units{1, 1, 1})
		}
	}
	p := join(t, w)
	for i := 0; i < w.NumTiles(); i++ {
		tile := w.Tile(i)
		if tile.Building == Keep && (tile.Owner != p || tile.Units != (Units{10, 5, 5}) || tile.Terrain == Crown) {
			t.Fatalf("keep = %v", tile)
		}
	}
	checkTotals(t, w)
}

func TestNoRoomOnlyWhenKeepsCoverTheMap(t *testing.T) {
	w := newWorld(t, 2, 60, "full")
	n := 0
	for {
		if _, err := w.AddPlayer(basic); err != nil {
			break
		}
		n++
	}
	free := 0
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Terrain != Mountain && tile.Terrain != Crown && tile.Building != Keep {
			free++
		}
	}
	if free != 0 || w.NumPlayers() != n {
		t.Fatalf("refused with %d hexes free, %d players", free, n)
	}
}

func TestRespawn(t *testing.T) {
	w := newWorld(t, 5, 4, "again")
	a, b := join(t, w), join(t, w)
	if err := w.Respawn(a); err == nil {
		t.Fatal("respawned a player who holds land")
	}
	if err := w.Respawn(9); err == nil {
		t.Fatal("respawned a stranger")
	}
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Owner == a {
			w.setUnits(i, Units{})
			w.setOwner(i, b)
		}
	}
	w.spend(a, w.Player(a).Gold)
	if err := w.Respawn(a); err != nil {
		t.Fatal(err.Error())
	}
	if pl := w.Player(a); pl.Tiles == 0 || pl.Gold != StartGold {
		t.Fatalf("after respawn: %v", pl)
	}
	checkTotals(t, w)
}

func TestLeader(t *testing.T) {
	w := newWorld(t, 5, 4, "lead")
	if w.Leader() != 0 {
		t.Fatal("an empty world has a leader")
	}
	a, b := join(t, w), join(t, w)
	w.setOwner(Index(5, 0, 0), b) // the crown
	w.Resolve(Turn{Epoch: 10, Seed: []byte("s")})
	if w.Leader() != b || w.Player(b).Score <= w.Player(a).Score {
		t.Fatalf("leader = %d, want %d", w.Leader(), b)
	}
}

// The two ways of finding the distance to the nearest keep must agree.
func TestKeepDistanceMethodsAgree(t *testing.T) {
	w := newWorld(t, 8, MaxPlayers, "gaps")
	var keeps []int
	for p := 0; p < 30; p++ {
		join(t, w)
		keeps = keeps[:0]
		for i := 0; i < w.NumTiles(); i++ {
			if w.Tile(i).Building == Keep {
				keeps = append(keeps, i)
			}
		}
		a, b := make([]byte, w.NumTiles()), make([]byte, w.NumTiles())
		for i := range a {
			a[i], b[i] = 16, 16
		}
		w.measure(a, keeps)
		w.flood(b, append([]int{}, keeps...))
		for i := range a {
			if a[i] != b[i] {
				t.Fatalf("%d keeps: hex %d is %d away measured, %d flooded", len(keeps), i, a[i], b[i])
			}
		}
	}
}
