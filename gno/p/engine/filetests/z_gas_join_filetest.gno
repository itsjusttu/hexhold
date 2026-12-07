// Gas of the same map plus 16 players joining.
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

func main() {
	println(world().NumPlayers(), "players")
}

// Gas:
// 365052906

// Output:
// 16 players
