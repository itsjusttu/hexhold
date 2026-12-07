// Gas of drawing a world map: radius 8 (217 hexes), 32 seats.
package main

import (
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

func main() {
	w, err := engine.New(engine.Config{Radius: 8, MaxPlayers: 32, Seed: []byte("gas")}, engine.NewRuleset())
	if err != nil {
		panic(err)
	}
	println(w.NumTiles(), "hexes,", len(w.Bytes()), "bytes")
}

// Gas:
// 19404651

// Output:
// 217 hexes, 2643 bytes
