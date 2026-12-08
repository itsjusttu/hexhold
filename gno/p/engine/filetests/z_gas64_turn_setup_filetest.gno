// Baseline for z_gas64_turn: world and orders, not resolved.
package main

import (
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
)

func world(players int) *engine.World {
	w, err := engine.New(engine.Config{Radius: engine.MaxRadius, MaxPlayers: engine.MaxPlayers, Seed: []byte("gas"), FreeHexes: 12, Upkeep: 16}, engine.NewRuleset())
	if err != nil {
		panic(err)
	}
	for p := 0; p < players; p++ {
		if _, err := w.AddPlayer([3]int{0, 1, 2}); err != nil {
			panic(err)
		}
	}
	return w
}

// turn orders all 64 players to recruit twice and to send one unit from the keep
// to each of its six neighbours: 512 orders, with many armies colliding.
func turn(w *engine.World) engine.Turn {
	t := engine.Turn{Epoch: 1, Seed: []byte("gas")}
	keeps := make([]int, engine.MaxPlayers+1)
	for i := 0; i < w.NumTiles(); i++ {
		if tile := w.Tile(i); tile.Building == engine.Keep {
			keeps[tile.Owner] = i
		}
	}
	for p := 1; p <= w.NumPlayers(); p++ {
		orders := []engine.Order{
			{Kind: engine.OrderRecruit, Tile: keeps[p], Class: 0, Count: 3},
			{Kind: engine.OrderRecruit, Tile: keeps[p], Class: 2, Count: 2},
		}
		for d := 0; d < engine.NumDirs; d++ {
			if to := w.Neighbor(keeps[p], d); to >= 0 {
				orders = append(orders, engine.Order{Kind: engine.OrderMarch, Tile: keeps[p], To: to, Units: engine.Units{1, 0, 0}})
			}
		}
		t.Orders = append(t.Orders, engine.PlayerOrders{Player: p, Orders: orders})
	}
	return t
}

func main() {
	println(len(turn(world(64)).Orders), "players with orders")
}

// Gas:
// 5956781964

// Output:
// 64 players with orders
