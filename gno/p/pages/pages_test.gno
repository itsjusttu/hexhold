package pages

import (
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
)

func TestRankingMatchesTheLeader(t *testing.T) {
	cfg := engine.Config{Radius: 6, MaxPlayers: 8, FreeHexes: 12, Seed: []byte("pages")}
	w, err := engine.New(cfg, engine.NewRuleset())
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 5; i++ {
		if _, err := w.AddPlayer([engine.NumClasses]int{0, 1, 2}); err != nil {
			t.Fatal(err)
		}
	}
	ranks := Ranking(w)
	if len(ranks) != 5 || ranks[0] != w.Leader() {
		t.Fatalf("ranking %v, leader %d", ranks, w.Leader())
	}
	for i := 1; i < len(ranks); i++ {
		a, b := w.Player(ranks[i-1]), w.Player(ranks[i])
		if a.Score < b.Score || a.Score == b.Score && a.Tiles < b.Tiles {
			t.Fatalf("ranking %v is out of order at %d", ranks, i)
		}
	}
}

func TestWords(t *testing.T) {
	for n, want := range map[int]string{1: "1st", 2: "2nd", 3: "3rd", 4: "4th", 11: "11th", 12: "12th", 13: "13th", 21: "21st", 102: "102nd"} {
		if got := Ordinal(n); got != want {
			t.Errorf("Ordinal(%d) = %q", n, got)
		}
	}
	for s, want := range map[int64]string{45: "45 s", 720: "12 min", 14700: "4 h 5 min", 7200: "2 h"} {
		if got := Duration(s); got != want {
			t.Errorf("Duration(%d) = %q", s, got)
		}
	}
	if got := Short(address("g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj")); got != "g1gh6m2p…cpnj" {
		t.Errorf("Short = %q", got)
	}
}

func TestBadgeTitles(t *testing.T) {
	if got := (Badge{Rank: 5, Season: 2, Score: 40}).Line("/r/x"); !strings.Contains(got, "Best person, 5th of [season 2](/r/x:season/2), 40 points") {
		t.Fatal(got)
	}
}
