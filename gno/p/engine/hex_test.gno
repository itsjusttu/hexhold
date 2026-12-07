package engine

import "testing"

func TestIndexAndCoordAreInverse(t *testing.T) {
	for radius := 1; radius <= MaxRadius; radius++ {
		next := 0
		for r := -radius; r <= radius; r++ {
			for q := -radius; q <= radius; q++ {
				i := Index(radius, q, r)
				if Distance(q, r, 0, 0) > radius {
					if i != -1 {
						t.Fatalf("radius %d: (%d,%d) is off the map but has index %d", radius, q, r, i)
					}
					continue
				}
				if i != next {
					t.Fatalf("radius %d: (%d,%d) has index %d, want %d", radius, q, r, i, next)
				}
				if gq, gr := Coord(radius, i); gq != q || gr != r {
					t.Fatalf("radius %d: Coord(%d) = (%d,%d), want (%d,%d)", radius, i, gq, gr, q, r)
				}
				next++
			}
		}
		if next != TileCount(radius) {
			t.Fatalf("radius %d: %d hexes, want %d", radius, next, TileCount(radius))
		}
	}
}

func TestNeighbors(t *testing.T) {
	const radius = 3
	for i := 0; i < TileCount(radius); i++ {
		seen := map[int]bool{}
		for d := 0; d < NumDirs; d++ {
			n := Neighbor(radius, i, d)
			if n < 0 {
				continue
			}
			if seen[n] || !Adjacent(radius, i, n) || !Adjacent(radius, n, i) {
				t.Fatalf("hex %d direction %d: bad neighbour %d", i, d, n)
			}
			seen[n] = true
		}
		q, r := Coord(radius, i)
		if ring := Distance(q, r, 0, 0); ring < radius && len(seen) != NumDirs {
			t.Fatalf("inner hex %d has %d neighbours", i, len(seen))
		}
		if Adjacent(radius, i, i) {
			t.Fatalf("hex %d is adjacent to itself", i)
		}
	}
}

func TestRotateKeepsRingAndHasOrderSix(t *testing.T) {
	const radius = 4
	w := newWorld(t, radius, 2, "rotate")
	for i := 0; i < TileCount(radius); i++ {
		j := i
		for k := 0; k < NumDirs; k++ {
			j = w.rotate(j)
			q1, r1 := Coord(radius, i)
			q2, r2 := Coord(radius, j)
			if Distance(q1, r1, 0, 0) != Distance(q2, r2, 0, 0) {
				t.Fatalf("rotating %d changed its ring", i)
			}
		}
		if j != i {
			t.Fatalf("six rotations of %d gave %d", i, j)
		}
	}
}

// The cached geometry of a world must agree with the package functions.
func TestCachedGeometryMatches(t *testing.T) {
	for _, radius := range []int{2, 5, MaxRadius} {
		w := newWorld(t, radius, 2, "cache")
		for i := 0; i < w.NumTiles(); i++ {
			q, r := Coord(radius, i)
			if cq, cr := w.Coord(i); cq != q || cr != r || w.Index(q, r) != i {
				t.Fatalf("radius %d: hex %d is cached as (%d,%d)", radius, i, cq, cr)
			}
			for d := 0; d < NumDirs; d++ {
				if w.Neighbor(i, d) != Neighbor(radius, i, d) {
					t.Fatalf("radius %d: hex %d direction %d differs", radius, i, d)
				}
			}
		}
		for i := 0; i < w.NumTiles() && radius == 2; i++ {
			for j := 0; j < w.NumTiles(); j++ {
				if w.adjacent(i, j) != Adjacent(radius, i, j) {
					t.Fatalf("adjacent(%d, %d) differs", i, j)
				}
			}
		}
	}
}
