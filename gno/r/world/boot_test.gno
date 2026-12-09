package world

import (
	"strings"
	"testing"
)

// Deploying builds nothing: the first crank starts season 1, so the package
// approval stays cheap. This test must run first, while no season exists, so
// it lives in the file that sorts first.
func TestTheFirstCrankStartsTheFirstSeason(cur realm, t *testing.T) {
	if current != nil {
		t.Fatal("a season exists before the first crank")
	}
	if got := Status(); !strings.Contains(got, `"starting":true`) {
		t.Fatalf("Status before the first season: %s", got)
	}
	if got := Render(""); !strings.Contains(got, "first season starts") {
		t.Fatalf("Render before the first season: %s", got)
	}
	testing.SetRealm(testing.NewUserRealm(alice))
	panics(t, "starts with the first Crank", func() { Join(cross(cur)) })

	if got := Crank(cross(cur), 1); got != "season 1 has begun" {
		t.Fatalf("first crank: %q", got)
	}
	if current.number != 1 || len(current.seats) != defaultBots || current.length != defaultEpoch {
		t.Fatalf("season %d with %d seats and %d-second epochs", current.number, len(current.seats), current.length)
	}
	if got := Crank(cross(cur), 1); got != "nothing to do" {
		t.Fatalf("second crank: %q", got)
	}
}
