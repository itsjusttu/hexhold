// PKGPATH: gno.land/r/test/gas
package gas

// Setup for the gas filetests: all 32 seats taken by scripted players, whose
// turn 1 orders are committed, revealed and due. The other filetests repeat
// this setup and add one operation; their gas minus this file's is its cost.

import (
	"chain"
	"strconv"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/bot/v1"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
	world "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v1"
)

const players = 32

func init(cur realm) {
	for p := 1; p <= players; p++ {
		testing.SetRealm(testing.NewUserRealm(chain.PackageAddress("gno.land/r/test/p" + strconv.Itoa(p))))
		world.Join(cross(cur))
	}
	state, _ := engine.Load(hexBytes(world.State()), engine.NewRuleset())
	orders := make([]string, players+1)
	for p := 1; p <= players; p++ {
		orders[p] = engine.FormatOrders(bot.Orders(state, p, bot.Styles(p)))
		testing.SetRealm(testing.NewUserRealm(chain.PackageAddress("gno.land/r/test/p" + strconv.Itoa(p))))
		world.Play(cross(cur), 1, world.Commitment(1, p, orders[p], "saltsalt"), "", "")
	}
	testing.SkipHeights(180)
	for p := 1; p <= players; p++ {
		testing.SetRealm(testing.NewUserRealm(chain.PackageAddress("gno.land/r/test/p" + strconv.Itoa(p))))
		world.Play(cross(cur), 2, "", orders[p], "saltsalt")
	}
	testing.SkipHeights(180)
}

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
// 1665127328

// Output:
// ready
