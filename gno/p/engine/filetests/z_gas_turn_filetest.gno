// Gas of a heavy epoch: z_gas_turn minus z_gas_turn_setup.
package main

import (
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

func world() *engine.World {
	w, err := engine.New(engine.Config{Radius: 8, MaxPlayers: 32, Seed: []byte("gas")}, engine.NewRuleset())
	if err != nil {
		panic(err)
	}
	for p := 0; p < 16; p++ {
		if _, err := w.AddPlayer([3]int{0, 1, 2}); err != nil {
			panic(err)
		}
	}
	return w
}

// turn orders every player to recruit twice and to send one unit from the
// keep to each of its six neighbours: 16 players x 8 orders.
func turn(w *engine.World) engine.Turn {
	t := engine.Turn{Epoch: 1, Seed: []byte("gas")}
	for p := 1; p <= w.NumPlayers(); p++ {
		keep := 0
		for i := 0; i < w.NumTiles(); i++ {
			if tile := w.Tile(i); tile.Owner == p && tile.Building == engine.Keep {
				keep = i
			}
		}
		orders := []engine.Order{
			{Kind: engine.OrderRecruit, Tile: keep, Class: 0, Count: 3},
			{Kind: engine.OrderRecruit, Tile: keep, Class: 2, Count: 2},
		}
		for d := 0; d < engine.NumDirs; d++ {
			if to := engine.Neighbor(w.Radius(), keep, d); to >= 0 {
				orders = append(orders, engine.Order{Kind: engine.OrderMarch, Tile: keep, To: to, Units: engine.Units{1, 0, 0}})
			}
		}
		t.Orders = append(t.Orders, engine.PlayerOrders{Player: p, Orders: orders})
	}
	return t
}

func main() {
	w := world()
	events, err := w.Resolve(turn(w))
	if err != nil {
		panic(err)
	}
	println(len(events), "events")
}

// Gas:
// 626290260

// Output:
// 170 events
