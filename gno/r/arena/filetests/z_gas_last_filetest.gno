// PKGPATH: gno.land/r/test/gas
package gas

// Gas of the page a person sees after their twelfth and last turn, every turn
// rebuilt from the link: this file minus z_gas_moves.

import (
	"strings"

	arena "gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/arena/v2"
)

func main() {
	println(len(arena.Render("play/gas/"+moves())) > 0)
}

// moves are the orders the bot would give, read from the auto page's Record
// form.
func moves() string {
	page := arena.Render("play/gas?auto=1")
	i := strings.Index(page, `name="moves" value="`) + len(`name="moves" value="`)
	return page[i : i+strings.IndexByte(page[i:], '"')]
}

// Gas:
// 1403110854

// Output:
// true
