package commit

import (
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

const scope = "test"

func commitTo(t *testing.T, r *Round, player int, orders, salt string) {
	if err := r.Commit(player, Hash(scope, r.Epoch(), player, orders, salt)); err != nil {
		t.Fatal(err.Error())
	}
}

// Four players: one reveals orders, one reveals an empty set, one commits and
// stays silent, one never sends anything. Only the third pays.
func TestOnlyABrokenCommitmentIsPenalised(t *testing.T) {
	w, err := engine.New(engine.Config{Radius: 6, MaxPlayers: 4, Seed: []byte("c")}, engine.NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	for p := 0; p < 4; p++ {
		if _, err := w.AddPlayer([engine.NumClasses]int{0, 1, 2}); err != nil {
			t.Fatal(err.Error())
		}
	}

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

	turn := r.Turn(nil)
	if len(turn.Forfeits) != 1 || turn.Forfeits[0] != 3 {
		t.Fatalf("forfeits = %v, want only player 3", turn.Forfeits)
	}
	if len(turn.Orders) != 1 || turn.Orders[0].Player != 1 {
		t.Fatalf("orders = %v", turn.Orders)
	}

	before := []engine.Player{}
	for p := 1; p <= 4; p++ {
		before = append(before, w.Player(p))
	}
	events, err := w.Resolve(turn)
	if err != nil {
		t.Fatal(err.Error())
	}
	forfeited := 0
	for _, e := range events {
		if e.Kind == engine.EvForfeit {
			forfeited++
			if e.Player != 3 {
				t.Fatalf("player %d was penalised", e.Player)
			}
		}
	}
	if forfeited != 1 {
		t.Fatalf("%d forfeits", forfeited)
	}
	for _, p := range []int{2, 4} {
		was := before[p-1]
		if got := w.Player(p).Gold; got != was.Gold+was.Income-was.Upkeep {
			t.Fatalf("player %d: gold %d -> %d without having done anything wrong", p, was.Gold, got)
		}
	}
}

func TestAnEmptyRoundPenalisesNobody(t *testing.T) {
	turn := NewRound(scope, 7).Turn([]byte("x"))
	if turn.Epoch != 7 || len(turn.Forfeits) != 0 || len(turn.Orders) != 0 || len(turn.Seed) != 32 {
		t.Fatalf("turn = %v", turn)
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
	turn := r.Turn(nil)
	want := []int{1, 2, 5, 9}
	for i, p := range turn.Forfeits {
		if p != want[i] {
			t.Fatalf("forfeits = %v", turn.Forfeits)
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

func TestBadOrdersCountAsNone(t *testing.T) {
	r := NewRound(scope, 1)
	commitTo(t, r, 1, "nonsense", "some-salt")
	if err := r.Reveal(1, "nonsense", "some-salt"); err != nil {
		t.Fatal(err.Error())
	}
	if turn := r.Turn(nil); len(turn.Orders) != 0 || len(turn.Forfeits) != 0 {
		t.Fatalf("turn = %v", turn)
	}
}

func TestSeedDependsOnSaltsAndExtra(t *testing.T) {
	seed := func(salt, extra string) string {
		r := NewRound(scope, 1)
		commitTo(t, r, 1, "", salt)
		if err := r.Reveal(1, "", salt); err != nil {
			t.Fatal(err.Error())
		}
		return string(r.Turn([]byte(extra)).Seed)
	}
	a := seed("salt-aaaa", "x")
	if a != seed("salt-aaaa", "x") {
		t.Fatal("the same round gave two seeds")
	}
	if a == seed("salt-bbbb", "x") || a == seed("salt-aaaa", "y") {
		t.Fatal("the seed ignores part of its input")
	}
}
