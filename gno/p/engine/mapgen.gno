package engine

import "errors"

// Labels keep the different draws from one seed independent.
const (
	drawTerrain = 't'
	drawGuard   = 'g'
	drawSpawn   = 's'
	drawLuck    = 'l'
)

const (
	goldGuard  = 5 // neutral units on a gold hex
	crownGuard = 6 // neutral units of each class on the crown
	spawnGap   = 3 // least distance between two keeps
)

// generate draws the map. Terrain has six-fold symmetry around the crown, so
// no side of the map is better than another. Mountains never touch each other,
// which keeps every passable hex reachable.
func (w *World) generate() {
	radius := w.Radius()
	seed := w.data[offSeed:headerSize]
	n := w.NumTiles()
	done := make([]bool, n)
	hasGold := false

	for i := 0; i < n; i++ {
		if done[i] {
			continue
		}
		var orbit [NumDirs]int
		j := i
		for k := 0; k < NumDirs; k++ {
			orbit[k] = j
			done[j] = true
			j = w.rotate(j)
		}
		q, r := w.Coord(i)
		ring := Distance(q, r, 0, 0)
		if ring == 0 {
			w.data[w.tileOff(i)+offTerrain] = Crown
			w.setUnits(i, Units{crownGuard, crownGuard, crownGuard})
			continue
		}

		roll := draw(seed, drawTerrain, i, 0) % 100
		t := Plain
		switch {
		case roll < 9:
			if ring > 1 && w.clearOfMountains(orbit) {
				t = Mountain
			}
		case roll < 27:
			t = Forest
		case roll < 41:
			t = Hill
		case roll < 50:
			t = Gold
		}
		hasGold = hasGold || t == Gold
		w.paint(orbit, t)
	}

	if !hasGold {
		// Every map has something to fight over besides the crown.
		i := w.Index(radius-1, 0)
		var orbit [NumDirs]int
		for k := 0; k < NumDirs; k++ {
			orbit[k] = i
			i = w.rotate(i)
		}
		w.paint(orbit, Gold)
	}
}

// paint sets the terrain of six symmetric hexes and posts guards on gold.
func (w *World) paint(orbit [NumDirs]int, t int) {
	var guard Units
	if t == Gold {
		class := draw(w.data[offSeed:headerSize], drawGuard, orbit[0], 0) % NumClasses
		guard[class] = goldGuard
	}
	for _, i := range orbit {
		w.data[w.tileOff(i)+offTerrain] = byte(t)
		w.setUnits(i, guard)
	}
}

func (w *World) clearOfMountains(orbit [NumDirs]int) bool {
	for _, i := range orbit {
		for d := 0; d < NumDirs; d++ {
			n := w.Neighbor(i, d)
			if n >= 0 && w.data[w.tileOff(n)+offTerrain] == Mountain {
				return false
			}
		}
	}
	return true
}

// AddPlayer brings a new player into the world with the given unit types (one
// per class) and returns the player's number.
func (w *World) AddPlayer(loadout [NumClasses]int) (int, error) {
	if w.busy {
		return 0, errResolving
	}
	for c, id := range loadout {
		u, ok := w.rules.Unit(id)
		if !ok || u.Class != c {
			return 0, errors.New("engine: loadout needs one known unit type per class")
		}
	}
	p := w.NumPlayers() + 1
	if p > w.MaxPlayers() {
		return 0, errors.New("engine: the world is full")
	}
	home, ok := w.spawnSite(p)
	if !ok {
		return 0, errors.New("engine: no room left for a new keep")
	}
	w.data[offNumPlayers] = byte(p)
	o := w.playerOff(p)
	w.put32(o+offGold, StartGold)
	w.put32(o+offSince, w.Epoch())
	for c, id := range loadout {
		w.data[o+offLoadout+c] = byte(id)
	}
	w.settle(p)
	w.found(p, home)
	return p, nil
}

// Respawn gives a player who has lost every hex a new keep. Score is kept.
func (w *World) Respawn(p int) error {
	if w.busy {
		return errResolving
	}
	if p < 1 || p > w.NumPlayers() {
		return errors.New("engine: unknown player")
	}
	if w.Player(p).Tiles > 0 {
		return errors.New("engine: this player still holds land")
	}
	home, ok := w.spawnSite(p)
	if !ok {
		return errors.New("engine: no room left for a new keep")
	}
	w.settle(p)
	if o := w.playerOff(p); w.get32(o+offGold) < StartGold {
		w.put32(o+offGold, StartGold)
	}
	w.found(p, home)
	return nil
}

// found places a keep, its garrison and the free hexes around it.
func (w *World) found(p, home int) {
	w.setOwner(home, p)
	w.setBuilding(home, Keep)
	w.setUnits(home, Units{10, 5, 5})
	for d := 0; d < NumDirs; d++ {
		n := w.Neighbor(home, d)
		if n < 0 {
			continue
		}
		t := w.Tile(n)
		if t.Owner == 0 && t.Units.Total() == 0 && t.Terrain != Mountain && t.Terrain != Crown {
			w.setOwner(n, p)
		}
	}
}

// spawnSite picks the free hex farthest from every keep, preferring the rim.
func (w *World) spawnSite(p int) (int, bool) {
	radius := w.Radius()
	n := w.NumTiles()
	var keeps []int // q, r pairs
	for i := 0; i < n; i++ {
		if w.data[w.base+i*tileSize+offBuilding] == Keep {
			q, r := w.Coord(i)
			keeps = append(keeps, q, r)
		}
	}

	best, bestScore, bestTie := -1, -1, -1
	for i := 0; i < n; i++ {
		t := w.Tile(i)
		if t.Owner != 0 || t.Units.Total() > 0 ||
			t.Terrain == Mountain || t.Terrain == Gold || t.Terrain == Crown {
			continue
		}
		q, r := w.Coord(i)
		gap := 2 * radius
		for k := 0; k < len(keeps) && gap >= spawnGap; k += 2 {
			if d := Distance(q, r, keeps[k], keeps[k+1]); d < gap {
				gap = d
			}
		}
		if gap < spawnGap {
			continue
		}
		score := gap*(radius+1) + Distance(q, r, 0, 0)
		if score < bestScore {
			continue
		}
		tie := draw(w.data[offSeed:headerSize], drawSpawn, i, p)
		if score > bestScore || tie > bestTie {
			best, bestScore, bestTie = i, score, tie
		}
	}
	return best, best >= 0
}
