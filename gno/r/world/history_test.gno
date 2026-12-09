package world

import (
	"strconv"
	"strings"
	"testing"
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
	if len(got) == 0 || got[len(got)-1].season != number || got[len(got)-1].rank != 1 {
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

	ranks := ranking(final.world)
	var given []badge
	for _, bg := range badges {
		if bg.season == number {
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
	if len(given) == 0 || given[0].rank != best {
		t.Fatalf("best person ranked %d; badges %+v", best, given)
	}
	for _, bg := range given {
		if !people[bg.owner] || final.seats[ranks[bg.rank-1]-1].owner != bg.owner {
			t.Fatalf("badge %+v does not match the standings", bg)
		}
		if bg.rank > podium && len(given) > 1 {
			t.Fatalf("badges %+v: an off-podium badge goes only to a lone best person", given)
		}
	}
}

func TestRankingBreaksTiesLikeTheLeader(cur realm, t *testing.T) {
	freshWithBots(cur, 4, 8)
	w := current.world
	if ranking(w)[0] != w.Leader() {
		t.Fatalf("ranking %v, leader %d", ranking(w), w.Leader())
	}
}
