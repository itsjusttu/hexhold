package bot

import (
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

func game(t *testing.T, players int) *engine.World {
	return configured(t, players, engine.Config{Radius: 4, MaxPlayers: players, Seed: []byte("bots")})
}

func configured(t *testing.T, players int, cfg engine.Config) *engine.World {
	w, err := engine.New(cfg, engine.NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	for p := 0; p < players; p++ {
		if _, err := w.AddPlayer([engine.NumClasses]int{0, 1, 2}); err != nil {
			t.Fatal(err.Error())
		}
	}
	return w
}

func turn(w *engine.World) engine.Turn {
	t := engine.Turn{Epoch: w.Epoch() + 1, Seed: []byte("bots")}
	for p := 1; p <= w.NumPlayers(); p++ {
		if orders := Orders(w, p, Styles(p)); len(orders) > 0 {
			t.Orders = append(t.Orders, engine.PlayerOrders{Player: p, Orders: orders})
		}
	}
	return t
}

// A bot's orders must be valid text and hardly ever be refused by the engine.
func TestBotsPlayLegally(t *testing.T) {
	w := game(t, 3)
	orders, rejected, battles := 0, 0, 0
	for epoch := 1; epoch <= 20; epoch++ {
		next := turn(w)
		for _, po := range next.Orders {
			if len(po.Orders) > engine.MaxOrders {
				t.Fatalf("epoch %d: %d orders", epoch, len(po.Orders))
			}
			if _, err := engine.ParseOrders(engine.FormatOrders(po.Orders)); err != nil {
				t.Fatalf("epoch %d: %s", epoch, err.Error())
			}
			orders += len(po.Orders)
		}
		events, err := w.Resolve(next)
		if err != nil {
			t.Fatal(err.Error())
		}
		for _, e := range events {
			switch e.Kind {
			case engine.EvRejected:
				rejected++
				t.Log("rejected:", e.Reason)
			case engine.EvBattle, engine.EvClash:
				battles++
			}
		}
	}
	if rejected > orders/20 {
		t.Fatalf("%d of %d orders were refused", rejected, orders)
	}
	if battles == 0 {
		t.Fatal("the bots never fought")
	}
}

// Newcomers join a map the bots have already filled, and stay idle. Their keeps
// are shielded, so the veterans must not march on them.
func TestBotsLeaveShieldedKeepsAlone(t *testing.T) {
	const veterans = 4
	w := configured(t, veterans, engine.Config{Radius: 3, MaxPlayers: 8, Seed: []byte("bots"), Shield: 200})
	for epoch := 1; epoch <= 25; epoch++ {
		w.Resolve(turn(w))
	}
	for w.NumPlayers() < 8 {
		if _, err := w.AddPlayer([engine.NumClasses]int{0, 1, 2}); err != nil {
			t.Fatal(err.Error())
		}
	}
	for epoch := 26; epoch <= 60; epoch++ {
		next := turn(w)
		var orders []engine.PlayerOrders
		for _, po := range next.Orders {
			if po.Player <= veterans {
				orders = append(orders, po)
			}
		}
		next.Orders = orders
		events, err := w.Resolve(next)
		if err != nil {
			t.Fatal(err.Error())
		}
		for _, e := range events {
			if e.Kind == engine.EvRejected && e.Reason == "the keep is under a newcomer shield" {
				t.Fatalf("epoch %d: player %d marched on a shielded keep", epoch, e.Player)
			}
		}
	}
}

func TestBotsAreDeterministic(t *testing.T) {
	a, b := game(t, 3), game(t, 3)
	for epoch := 1; epoch <= 5; epoch++ {
		a.Resolve(turn(a))
		b.Resolve(turn(b))
	}
	if a.Hash() != b.Hash() {
		t.Fatal("the same game went two ways")
	}
}

func TestAPlayerWithNoLandGivesNoOrders(t *testing.T) {
	w := game(t, 2)
	if orders := Orders(w, 9, Styles(0)); orders != nil {
		t.Fatalf("orders = %v", orders)
	}
}
