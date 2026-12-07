// The largest world with 63 of 64 seats taken.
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

func main() {
	println(world(63).NumPlayers(), "players")
}

// Gas:
// 5830030590

// Output:
// 63 players
