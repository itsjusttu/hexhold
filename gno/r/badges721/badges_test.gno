package badges721

import (
	"strings"
	"testing"
)

const (
	alice = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	bob   = address("g1x5cgx86c4ca54p6mmrcfe0gh4la8jtz5y2ws5s")
)

func fakeWorld(addr string) string {
	if addr == alice.String() {
		return "[[1,1,410],[3,2,288]]"
	}
	return "[]"
}

func TestFind(t *testing.T) {
	for _, c := range []struct {
		list        string
		season      int
		rank, score int
		ok          bool
	}{
		{"[[1,1,410],[3,2,288]]", 3, 2, 288, true},
		{"[[1,1,410]]", 1, 1, 410, true},
		{"[[1,1,410]]", 2, 0, 0, false},
		{"[]", 1, 0, 0, false},
	} {
		rank, score, ok := find(c.list, c.season)
		if rank != c.rank || score != c.score || ok != c.ok {
			t.Fatalf("find(%q, %d) = %d %d %v", c.list, c.season, rank, score, ok)
		}
	}
}

func TestClaimOnceAndOnlyYourOwn(cur realm, t *testing.T) {
	badgesOf = fakeWorld
	testing.SetRealm(testing.NewUserRealm(alice))
	if got := Claim(cross(cur), 3); got != "S3-R2" {
		t.Fatal(got)
	}
	if revive(func() { Claim(cross(cur), 3) }) == nil {
		t.Fatal("a badge was claimed twice")
	}
	if revive(func() { Claim(cross(cur), 2) }) == nil {
		t.Fatal("a season without a badge was claimed")
	}
	testing.SetRealm(testing.NewUserRealm(bob))
	if revive(func() { Claim(cross(cur), 1) }) == nil {
		t.Fatal("bob claimed alice's badge")
	}
	if owner, err := OwnerOf("S3-R2"); err != nil || owner != alice {
		t.Fatal(owner, err)
	}
	if BalanceOf(alice) != 1 || BalanceOf(bob) != 0 || TotalSupply() != 1 {
		t.Fatal("wrong balances")
	}
	if got := Claimed(alice.String()); got != `["S3-R2"]` {
		t.Fatal(got)
	}
	if got := Claimed(bob.String()); got != "[]" {
		t.Fatal(got)
	}
	page := Render("")
	for _, want := range []string{"**Claimed:** 1", "| `S3-R2` | 🥈 Second of [season 3]", "<gno-form exec=\"Claim\">"} {
		if !strings.Contains(page, want) {
			t.Fatalf("the page lacks %q:\n%s", want, page)
		}
	}
	if Teller().TotalSupply() != 1 || Name() != "Hexhold Badges" || Symbol() != "HXB" {
		t.Fatal("wrong token info")
	}
}
