// PKGPATH: gno.land/r/test/gas
package gas

// Setup for the gas filetests: all 32 seats taken, 24 by people and 8 by house
// bots. The people's turn 1 orders, written by the scripted player, are
// committed, revealed and due. The other filetests repeat this setup and add
// one operation; their gas minus this file's is its cost.

import (
	"chain"
	"strconv"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/bot/v2"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
	world "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v4"
)

const people = 24 // and the 8 house bots of a new world: every seat is taken

func init(cur realm) {
	world.Crank(cross(cur), 1) // the first crank starts season 1
	var seats []int
	for i := 1; i <= people; i++ {
		testing.SetRealm(testing.NewUserRealm(person(i)))
		seats = append(seats, world.Join(cross(cur)))
	}
	state, _ := engine.Load(hexBytes(world.State()), engine.NewRuleset())
	orders := make([]string, people+1)
	for i, p := range seats {
		orders[i+1] = engine.FormatOrders(bot.Orders(state, p, bot.Styles(p)))
		testing.SetRealm(testing.NewUserRealm(person(i + 1)))
		world.Play(cross(cur), 1, world.Commitment(1, p, orders[i+1], "saltsalt"), "", "")
	}
	testing.SkipHeights(180)
	for i := 1; i <= people; i++ {
		testing.SetRealm(testing.NewUserRealm(person(i)))
		world.Play(cross(cur), 2, "", orders[i], "saltsalt")
	}
	testing.SkipHeights(180)
}

func person(i int) address { return chain.PackageAddress("gno.land/r/test/p" + strconv.Itoa(i)) }

func hexBytes(s string) []byte {
	out := make([]byte, len(s)/2)
	for i := range out {
		v, _ := strconv.ParseUint(s[2*i:2*i+2], 16, 8)
		out[i] = byte(v)
	}
	return out
}

func main(cur realm) {
	println("ready")
}

// Gas:
// 1627417017

// Output:
// ready
