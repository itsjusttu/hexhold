package commit

import (
	"strings"
	"testing"
)

const scope = "test"

func commitTo(t *testing.T, r *Round, player int, orders, salt string) {
	if err := r.Commit(player, Hash(scope, r.Epoch(), player, orders, salt)); err != nil {
		t.Fatal(err.Error())
	}
}

// Four players: one reveals orders, one reveals an empty set, one commits and
// stays silent, one never sends anything. Only the third is a forfeit; the
// world realm's tests check what that costs.
func TestOnlyABrokenCommitmentIsAForfeit(t *testing.T) {
	r := NewRound(scope, 1)
	commitTo(t, r, 1, "B:0:2", "salt-one-1")
	commitTo(t, r, 2, "", "salt-two-2")
	commitTo(t, r, 3, "B:0:2", "salt-three")
	if err := r.Reveal(1, "B:0:2", "salt-one-1"); err != nil {
		t.Fatal(err.Error())
	}
	if err := r.Reveal(2, "", "salt-two-2"); err != nil {
		t.Fatal(err.Error())
	}
	out := r.Outcome(nil)
	if len(out.Forfeits) != 1 || out.Forfeits[0] != 3 {
		t.Fatalf("forfeits = %v, want only player 3", out.Forfeits)
	}
	if len(out.Revealed) != 1 || out.Revealed[0] != (Revealed{1, "B:0:2"}) {
		t.Fatalf("revealed = %v", out.Revealed)
	}
}

func TestADroppedSeatIsNoForfeit(t *testing.T) {
	r := NewRound(scope, 1)
	commitTo(t, r, 2, "", "salt-two-2")
	commitTo(t, r, 4, "", "salt-four4")
	r.Drop(2)
	r.Drop(3) // nothing to drop
	if c, _ := r.Committed(2); c {
		t.Fatal("player 2 still has a commitment")
	}
	if out := r.Outcome(nil); len(out.Forfeits) != 1 || out.Forfeits[0] != 4 {
		t.Fatalf("forfeits = %v, want only player 4", out.Forfeits)
	}
}

func TestAnEmptyRoundPenalisesNobody(t *testing.T) {
	out := NewRound(scope, 7).Outcome([]byte("x"))
	if out.Epoch != 7 || len(out.Forfeits) != 0 || len(out.Revealed) != 0 || len(out.Seed) != 32 {
		t.Fatalf("outcome = %v", out)
	}
}

func TestRevealMustMatch(t *testing.T) {
	r := NewRound(scope, 3)
	commitTo(t, r, 2, "B:0:2", "correct-salt")
	for name, try := range map[string][2]string{
		"other orders": {"B:0:3", "correct-salt"},
		"other salt":   {"B:0:2", "another-salt"},
		"short salt":   {"B:0:2", "short"},
		"long salt":    {"B:0:2", strings.Repeat("x", 65)},
		"split moved":  {"B:0:", "2correct-salt"},
	} {
		if err := r.Reveal(2, try[0], try[1]); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	if err := r.Reveal(1, "B:0:2", "correct-salt"); err == nil {
		t.Error("revealed without a commitment")
	}
	if err := r.Reveal(2, "B:0:2", "correct-salt"); err != nil {
		t.Fatal(err.Error())
	}
	if err := r.Reveal(2, "B:0:2", "correct-salt"); err == nil {
		t.Error("revealed twice")
	}
	if err := r.Commit(2, Hash(scope, 3, 2, "", "correct-salt")); err == nil {
		t.Error("committed again after revealing")
	}
}

func TestAHashIsBoundToItsPlace(t *testing.T) {
	base := Hash("a", 1, 1, "B:0:2", "some-salt")
	for _, other := range []string{
		Hash("b", 1, 1, "B:0:2", "some-salt"),
		Hash("a", 2, 1, "B:0:2", "some-salt"),
		Hash("a", 1, 2, "B:0:2", "some-salt"),
	} {
		if other == base {
			t.Fatal("two places share a commitment")
		}
	}
}

func TestCommitmentsAreKeptByPlayer(t *testing.T) {
	r := NewRound(scope, 1)
	for _, p := range []int{5, 2, 9, 1} {
		commitTo(t, r, p, "", "some-salt")
	}
	commitTo(t, r, 5, "B:0:2", "some-salt") // replaced before revealing
	out := r.Outcome(nil)
	want := []int{1, 2, 5, 9}
	for i, p := range out.Forfeits {
		if p != want[i] {
			t.Fatalf("forfeits = %v", out.Forfeits)
		}
	}
	if err := r.Reveal(5, "B:0:2", "some-salt"); err != nil {
		t.Fatal(err.Error())
	}
	if c, v := r.Committed(5); !c || !v {
		t.Fatal("player 5 is not marked as revealed")
	}
	if c, _ := r.Committed(3); c {
		t.Fatal("player 3 never committed")
	}
	if err := r.Commit(0, Hash(scope, 1, 0, "", "some-salt")); err == nil {
		t.Error("accepted player 0")
	}
	if err := r.Commit(3, "abc"); err == nil {
		t.Error("accepted a short hash")
	}
}

// Orders are the game's business: any text that matches is a valid reveal.
func TestOrdersAreOpaque(t *testing.T) {
	r := NewRound(scope, 1)
	commitTo(t, r, 1, "nonsense", "some-salt")
	if err := r.Reveal(1, "nonsense", "some-salt"); err != nil {
		t.Fatal(err.Error())
	}
	if out := r.Outcome(nil); len(out.Revealed) != 1 || out.Revealed[0].Orders != "nonsense" || len(out.Forfeits) != 0 {
		t.Fatalf("outcome = %v", out)
	}
}

func TestSeedDependsOnSaltsAndExtra(t *testing.T) {
	seed := func(salt, extra string) string {
		r := NewRound(scope, 1)
		commitTo(t, r, 1, "", salt)
		if err := r.Reveal(1, "", salt); err != nil {
			t.Fatal(err.Error())
		}
		return string(r.Outcome([]byte(extra)).Seed)
	}
	a := seed("salt-aaaa", "x")
	if a != seed("salt-aaaa", "x") {
		t.Fatal("the same round gave two seeds")
	}
	if a == seed("salt-bbbb", "x") || a == seed("salt-aaaa", "y") {
		t.Fatal("the seed ignores part of its input")
	}
}
