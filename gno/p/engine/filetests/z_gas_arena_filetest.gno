// Gas of a whole quick game: radius 3, 3 players, 12 epochs, as a free query would replay it.
package main

import (
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

func main() {
	w, err := engine.New(engine.Config{Radius: 3, MaxPlayers: 3, Seed: []byte("arena")}, engine.NewRuleset())
	if err != nil {
		panic(err)
	}
	for p := 0; p < 3; p++ {
		if _, err := w.AddPlayer([3]int{0, 1, 2}); err != nil {
			panic(err)
		}
	}
	events := 0
	for epoch := 1; epoch <= 12; epoch++ {
		// Everyone marches their armies toward the crown and recruits.
		t := engine.Turn{Epoch: epoch, Seed: []byte("arena")}
		for p := 1; p <= 3; p++ {
			var orders []engine.Order
			for i := 0; i < w.NumTiles() && len(orders) < engine.MaxOrders; i++ {
				tile := w.Tile(i)
				if tile.Owner != p {
					continue
				}
				if tile.Building == engine.Keep {
					orders = append(orders, engine.Order{Kind: engine.OrderRecruit, Tile: i, Class: epoch % 3, Count: 2})
				}
				if tile.Units.Total() > 0 && len(orders) < engine.MaxOrders {
					orders = append(orders, engine.Order{Kind: engine.OrderMarch, Tile: i, To: toward(w, i), Units: tile.Units})
				}
			}
			t.Orders = append(t.Orders, engine.PlayerOrders{Player: p, Orders: orders})
		}
		ev, err := w.Resolve(t)
		if err != nil {
			panic(err)
		}
		events += len(ev)
	}
	println(events, "events")
}

// toward is the neighbour of i closest to the centre.
func toward(w *engine.World, i int) int {
	best, bestDist := i, 99
	for d := 0; d < engine.NumDirs; d++ {
		n := engine.Neighbor(w.Radius(), i, d)
		if n < 0 || w.Tile(n).Terrain == engine.Mountain {
			continue
		}
		q, r := engine.Coord(w.Radius(), n)
		if dist := engine.Distance(q, r, 0, 0); dist < bestDist {
			best, bestDist = n, dist
		}
	}
	return best
}

// Gas:
// 204057208

// Output:
// 260 events
