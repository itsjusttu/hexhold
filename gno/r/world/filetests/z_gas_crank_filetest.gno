// PKGPATH: gno.land/r/test/gas
package gas

// Gas of resolving turn 1 of a full world in one Crank call: this file minus
// z_gas_setup. It is the most expensive turn: the house bots decide twice,
// for turn 1 and turn 2.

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
	println(world.Crank(cross(cur), 128))
}

// Gas:
// 1956488206

// Output:
// turn 1 resolved
