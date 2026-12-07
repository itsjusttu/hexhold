package engine

import (
	"strconv"
	"testing"
)

// randomTurn gives every player a handful of plausible orders, drawn from the
// seed. Armies are sent toward anything that is not already theirs, so games
// reach battles and clashes quickly.
func randomTurn(w *World, epoch int, seed string) Turn {
	key := []byte(seed + "/" + strconv.Itoa(epoch))
	turn := Turn{Epoch: epoch, Seed: key}
	for p := 1; p <= w.NumPlayers(); p++ {
		var orders []Order
		for i := 0; i < w.NumTiles() && len(orders) < MaxOrders; i++ {
			t := w.Tile(i)
			if t.Owner != p {
				continue
			}
			roll := draw(key, 'x', p, i)
			b, _ := w.rules.Building(t.Building)
			switch {
			case b.Barracks && roll%2 == 0:
				orders = append(orders, Order{Kind: OrderRecruit, Tile: i, Class: roll / 2 % NumClasses, Count: 1 + roll/8%4})
			case t.Units.Total() > 0:
				to := Neighbor(w.Radius(), i, roll%NumDirs)
				if to < 0 {
					continue
				}
				orders = append(orders, Order{Kind: OrderMarch, Tile: i, To: to, Units: t.Units})
			case t.Building == NoBuilding && roll%5 == 0:
				orders = append(orders, Order{Kind: OrderBuild, Tile: i, Building: Farm + roll/5%3})
			}
		}
		if len(orders) > 0 {
			turn.Orders = append(turn.Orders, PlayerOrders{Player: p, Orders: orders})
		}
	}
	if draw(key, 'f', 0, 0)%4 == 0 {
		turn.Forfeits = []int{1 + draw(key, 'f', 1, 0)%w.NumPlayers()}
	}
	return turn
}

func startGame(t *testing.T, seed string, players int) *World {
	w, err := New(Config{Radius: 4, MaxPlayers: 8, Seed: []byte(seed), FreeHexes: 12, Upkeep: 32, Shield: 4}, NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	for p := 0; p < players; p++ {
		join(t, w)
	}
	return w
}

func TestRandomGamesKeepInvariants(t *testing.T) {
	clashes, battles, captures := 0, 0, 0
	for g := 0; g < 3; g++ {
		seed := "game" + strconv.Itoa(g)
		w := startGame(t, seed, 4)
		size := len(w.Bytes())
		for epoch := 1; epoch <= 25; epoch++ {
			events, err := w.Resolve(randomTurn(w, epoch, seed))
			if err != nil {
				t.Fatal(err.Error())
			}
			checkTotals(t, w)
			if len(w.Bytes()) != size {
				t.Fatal("the world changed size")
			}
			for _, e := range events {
				switch e.Kind {
				case EvClash:
					clashes++
				case EvBattle:
					battles++
				case EvCaptured:
					captures++
				}
			}
			for p := 1; p <= w.NumPlayers(); p++ {
				if w.Player(p).Gold < 0 {
					t.Fatalf("player %d is in debt", p)
				}
				if w.Player(p).Tiles == 0 {
					w.Respawn(p)
				}
			}
		}
	}
	if clashes == 0 || battles == 0 || captures == 0 {
		t.Fatalf("games saw %d clashes, %d battles, %d captures", clashes, battles, captures)
	}
}

func TestAnyStepSizeGivesTheSameResult(t *testing.T) {
	const seed = "steps"
	w := startGame(t, seed, 4)
	for epoch := 1; epoch <= 12; epoch++ {
		before := w.Bytes()
		turn := randomTurn(w, epoch, seed)
		whole, err := w.Resolve(turn)
		if err != nil {
			t.Fatal(err.Error())
		}
		for _, limit := range []int{1, 3} {
			other, _ := Load(before, w.Rules())
			r, err := other.Begin(turn)
			if err != nil {
				t.Fatal(err.Error())
			}
			var events []Event
			for !r.Done() {
				events = append(events, other.Step(r, limit)...)
			}
			if other.Hash() != w.Hash() || len(events) != len(whole) {
				t.Fatalf("epoch %d, step %d: a different result", epoch, limit)
			}
			for i, e := range events {
				if e.Kind != whole[i].Kind || e.Tile != whole[i].Tile || e.Player != whole[i].Player {
					t.Fatalf("epoch %d, step %d: event %d differs", epoch, limit, i)
				}
			}
		}
	}
}

func TestRecomputeAndVerify(t *testing.T) {
	const seed = "verify"
	w := startGame(t, seed, 3)
	for epoch := 1; epoch <= 5; epoch++ {
		w.Resolve(randomTurn(w, epoch, seed))
	}
	before := w.Bytes()
	turn := randomTurn(w, 6, seed)
	w.Resolve(turn)
	want := w.Hash()

	after, events, err := Recompute(before, w.Rules(), turn)
	if err != nil {
		t.Fatal(err.Error())
	}
	got, _ := Load(after, w.Rules())
	if got.Hash() != want || len(events) == 0 {
		t.Fatal("Recompute disagrees with the played turn")
	}
	if !Verify(before, w.Rules(), turn, want) {
		t.Fatal("Verify rejects the true result")
	}
	if Verify(before, w.Rules(), turn, "00") {
		t.Fatal("Verify accepts a wrong hash")
	}
	turn.Seed = []byte("other")
	if _, _, err := Recompute(before[:10], w.Rules(), turn); err == nil {
		t.Fatal("Recompute accepted a corrupt world")
	}
}

// New players must be able to join a live world at any point of a season. The
// only refusal is while an epoch is partly resolved, which is over as soon as
// the resolution finishes.
func TestPlayersCanJoinAtAnyTimeInASeason(t *testing.T) {
	const seed = "midseason"
	w := newWorld(t, 5, 32, seed)
	join(t, w)
	join(t, w)
	for epoch := 1; epoch <= 40; epoch++ {
		r, err := w.Begin(randomTurn(w, epoch, seed))
		if err != nil {
			t.Fatal(err.Error())
		}
		w.Step(r, 1)
		if !r.Done() {
			if _, err := w.AddPlayer(basic); err == nil {
				t.Fatalf("epoch %d: joined in the middle of a resolution", epoch)
			}
		}
		for !r.Done() {
			w.Step(r, 4)
		}
		if epoch%4 == 0 {
			p, err := w.AddPlayer(basic)
			if err != nil {
				t.Fatalf("epoch %d: %s", epoch, err.Error())
			}
			if got := w.Player(p); got.Tiles == 0 || got.Gold != StartGold || got.Score != 0 {
				t.Fatalf("epoch %d: the newcomer starts with %v", epoch, got)
			}
			checkTotals(t, w)
		}
	}
	if w.NumPlayers() != 12 {
		t.Fatalf("%d players", w.NumPlayers())
	}
}

// A fixed game must always end in the same world. If this fails after a rules
// change, the change breaks old replays: deploy it as a new engine version.
func TestGoldenGame(t *testing.T) {
	w := startGame(t, "golden", 3)
	for epoch := 1; epoch <= 10; epoch++ {
		if _, err := w.Resolve(randomTurn(w, epoch, "golden")); err != nil {
			t.Fatal(err.Error())
		}
	}
	const want = "48c47ed9c73b72e8ab67b1e3355ae4719423386eb702d6ad73a49f58f461aeb4"
	if got := w.Hash(); got != want {
		t.Fatalf("hash = %s", got)
	}
}
