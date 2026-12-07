// PKGPATH: gno.land/r/test/gas
package gas

// Gas of the replay page of a turn of 32 players: this file minus
// z_gas_crank.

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
	world.Crank(cross(cur), 128)
	println(len(world.Render("turn/1")) > 0)
}

// Gas:
// 2202601402

// Output:
// true
