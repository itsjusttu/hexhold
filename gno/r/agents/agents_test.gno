package agents

import (
	"strings"
	"testing"
)

const status = `{"season":1,"players":[{"player":1,"name":"House bot 1","bot":true,"address":"","hexes":5,"score":3},` +
	`{"player":2,"name":"Player 2","bot":false,"address":"g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5","seen":0,"hexes":14,"gold":80,"score":27,"shield":0}],"treaties":[]}`

func TestStandingReadsTheWorldStatus(t *testing.T) {
	p, hexes, score, ok := standing(status, address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5"))
	if !ok || p != 2 || hexes != 14 || score != 27 {
		t.Fatalf("got %d %d %d %v", p, hexes, score, ok)
	}
	if _, _, _, ok := standing(status, address("g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj")); ok {
		t.Fatal("an absent address has a seat")
	}
}

func TestRegister(cur realm, t *testing.T) {
	bot := address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	testing.SetRealm(testing.NewUserRealm(bot))
	for _, bad := range [][2]string{{"", "https://x.dev"}, {"<script>", "https://x.dev"}, {"Ok", "http://x.dev"}, {"Ok", "https://x.dev/a b"}} {
		if revive(func() { Register(cross(cur), bad[0], bad[1]) }) == nil {
			t.Fatalf("Register(%q, %q) was accepted", bad[0], bad[1])
		}
	}
	if got := Register(cross(cur), "Scout", "https://github.com/x/scout"); got != "registered Scout" {
		t.Fatal(got)
	}
	if got := Register(cross(cur), "Scout Two", "https://github.com/x/scout"); got != "updated Scout Two" {
		t.Fatal(got)
	}
	page := Render("")
	for _, want := range []string{"| 1 | Scout Two `g1jg8mtu…sqf5` | not playing | 0 | 0 | 0 | [code](https://github.com/x/scout) |"} {
		if !strings.Contains(page, want) {
			t.Fatalf("the board lacks %q:\n%s", want, page)
		}
	}
}
