// PKGPATH: gno.land/r/test/gas
package gas

// Gas of the heaviest arena page: a bot plays a whole battle for the person.

import arena "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v1"

func main() {
	println(len(arena.Render("play/gas?auto=1")) > 0)
}

// Gas:
// 729917643

// Output:
// true
