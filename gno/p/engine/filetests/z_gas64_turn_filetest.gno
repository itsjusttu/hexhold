// A fully loaded epoch of the largest world, resolved 32 units of work at a time.
package main

import (
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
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
	w := world(64)
	r, err := w.Begin(turn(w))
	if err != nil {
		panic(err)
	}
	calls, battles, clashes := 0, 0, 0
	for !r.Done() {
		calls++
		for _, e := range w.Step(r, 32) {
			switch e.Kind {
			case engine.EvBattle:
				battles++
			case engine.EvClash:
				clashes++
			}
		}
	}
	println(calls, "steps of 32,", battles, "battles,", clashes, "clashes")
}

// Gas:
// 6199540064

// Output:
// 11 steps of 32, 59 battles, 0 clashes
