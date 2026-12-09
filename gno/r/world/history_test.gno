package world

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/pages/v1"
)

func endSeason(cur realm) {
	for i := 0; i < current.turns+2; i++ {
		nextEpoch()
	}
	crankAll(cur)
}

func TestTheWinnerKeepsABadge(cur realm, t *testing.T) {
	fresh(cur, 3)
	number := current.number
	join(cur, t, alice)
	endSeason(cur)

	got := badgesOf(alice)
	if len(got) == 0 || got[len(got)-1].Season != number || got[len(got)-1].Rank != 1 {
		t.Fatalf("alice's badges: %+v", got)
	}
	if !strings.Contains(Badges(alice.String()), "["+strconv.Itoa(number)+",1,") {
		t.Fatal(Badges(alice.String()))
	}
	if got := Badges(user("nobody").String()); got != "[]" {
		t.Fatal(got)
	}
	for page, want := range map[string]string{
		"badges":                         "🏆 Champion",
		"season/" + strconv.Itoa(number): "Final standings",
		"":                               "[Season " + strconv.Itoa(number) + "]",
		"season/999":                     "not in the history",
	} {
		if got := Render(page); !strings.Contains(got, want) {
			t.Fatalf("%q lacks %q:\n%s", page, want, got)
		}
	}
	if !strings.Contains(History(), `"season":`+strconv.Itoa(number)+`,"turns":3,"players":1,"winner":"`+alice.String()) {
		t.Fatal(History())
	}
}

// The podium earns badges; when house bots fill it, the best-placed person
// still gets one.
func TestBadgesGoToPeopleOnly(cur realm, t *testing.T) {
	freshWithBots(cur, 4, 6)
	number := current.number
	people := map[address]bool{alice: true, bob: true, carol: true}
	for a := range people {
		join(cur, t, a)
	}
	final := current
	endSeason(cur)

	ranks := pages.Ranking(final.world)
	var given []pages.Badge
	for _, bg := range badges {
		if bg.Season == number {
			given = append(given, bg)
		}
	}
	best := 0
	for i, p := range ranks {
		if !final.seats[p-1].bot() {
			best = i + 1
			break
		}
	}
	if len(given) == 0 || given[0].Rank != best {
		t.Fatalf("best person ranked %d; badges %+v", best, given)
	}
	for _, bg := range given {
		if !people[bg.Owner] || final.seats[ranks[bg.Rank-1]-1].owner != bg.Owner {
			t.Fatalf("badge %+v does not match the standings", bg)
		}
		if bg.Rank > podium && len(given) > 1 {
			t.Fatalf("badges %+v: an off-podium badge goes only to a lone best person", given)
		}
	}
}

func TestRankingBreaksTiesLikeTheLeader(cur realm, t *testing.T) {
	freshWithBots(cur, 4, 8)
	w := current.world
	if pages.Ranking(w)[0] != w.Leader() {
		t.Fatalf("ranking %v, leader %d", pages.Ranking(w), w.Leader())
	}
}
