// PKGPATH: gno.land/r/test/gas
package gas

// Setup for z_gas_last: the moves of a whole battle, from the auto page.

import (
	"strings"

	arena "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v2"
)

func main() {
	println(len(moves()) > 0)
}

func moves() string {
	page := arena.Render("play/gas?auto=1")
	i := strings.Index(page, `name="moves" value="`) + len(`name="moves" value="`)
	return page[i : i+strings.IndexByte(page[i:], '"')]
}

// Gas:
// 784213517

// Output:
// true
