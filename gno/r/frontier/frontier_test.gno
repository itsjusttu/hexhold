package frontier

import (
	"strings"
	"testing"

	"gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/world/v4"
)

func TestTheTypesAreRegistered(t *testing.T) {
	rules := world.Rules()
	for _, want := range []string{
		`"name":"Pikeman","class":0,"attack":6,"defense":16,"cost":11,"plugin":"gno.land/r/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/plugins/frontier/v1"`,
		`"name":"Horse Archer","class":2`,
		`"name":"Outpost","cost":70,"defense":30,"income":4,"barracks":false`,
	} {
		if !strings.Contains(rules, want) {
			t.Fatalf("Rules() lacks %s:\n%s", want, rules)
		}
	}
	if pikeman != 3 || horseArcher != 4 || outpost != 5 {
		t.Fatalf("ids %d %d %d", pikeman, horseArcher, outpost)
	}
	if !strings.Contains(Render(""), "JoinWith(3, 1, 4)") {
		t.Fatal(Render(""))
	}
}
