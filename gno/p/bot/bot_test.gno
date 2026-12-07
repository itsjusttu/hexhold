package bot

import (
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v1"
)

func game(t *testing.T, players int) *engine.World {
	w, err := engine.New(engine.Config{Radius: 4, MaxPlayers: players, Seed: []byte("bots")}, engine.NewRuleset())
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
