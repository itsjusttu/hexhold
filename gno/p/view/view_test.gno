package view

import (
	"net/url"
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
)

var loadout = [engine.NumClasses]int{0, 1, 2}

func world(t *testing.T) *engine.World {
	w, err := engine.New(engine.Config{Radius: 3, MaxPlayers: 2, Seed: []byte("view")}, engine.NewRuleset())
	if err != nil {
		t.Fatal(err.Error())
	}
	for i := 0; i < 2; i++ {
		if _, err := w.AddPlayer(loadout); err != nil {
			t.Fatal(err.Error())
		}
	}
	return w
}

func name(p int) string { return "P" + strconv.Itoa(p) }

func TestATurnReadsInWords(t *testing.T) {
	w := world(t)
	before, _ := engine.Load(w.Bytes(), w.Rules())
	keep := -1
	for i := 0; i < w.NumTiles(); i++ {
		if w.Tile(i).Owner == 1 && w.Tile(i).Building == engine.Keep {
			keep = i
		}
	}
	events, err := w.Resolve(engine.Turn{Epoch: 1, Orders: []engine.PlayerOrders{
		{Player: 1, Orders: []engine.Order{{Kind: engine.OrderRecruit, Tile: keep, Class: engine.Archer, Count: 2}}},
	}})
	if err != nil {
		t.Fatal(err.Error())
	}
	want := "P1 recruited 2 archers at hex " + strconv.Itoa(keep) + " for 24 gold."
	if got := Event(w, events[0], name); got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
	table, changed := Changes(before, w, name)
	if !changed[keep] || !strings.Contains(table, "| "+strconv.Itoa(keep)+" | P1 | 10 spearmen, 5 riders, 5 archers → 10 spearmen, 5 riders, 7 archers") {
		t.Fatal(table)
	}
	if img := Map(w, changed, false); !strings.HasPrefix(img, "![map](data:image/svg+xml;base64,") {
		t.Fatal(img[:40])
	}
}

func TestTheOrderFormRoundTrips(t *testing.T) {
	w := world(t)
	q := url.Values{
		"rhex": {"5"}, "rcount": {"3"}, "recruit_unit": {"riders"},
		"bhex": {"5"}, "building": {"tower"},
		"m1from": {"5"}, "m1to": {"6"}, "m1count": {"2"}, "march_1_unit": {"archers"},
		"orders": {"M:5:4:1:0:0"},
	}
	orders, problem := ReadOrders(q, w)
	if problem != "" || orders != "R:5:1:3;B:5:3;M:5:6:0:0:2;M:5:4:1:0:0" {
		t.Fatalf("orders %q, problem %q", orders, problem)
	}
	var b strings.Builder
	OrderFields(&b, q, w, loadout)
	for _, want := range []string{`name="rhex" type="number" description="Recruit at hex (your keep or a barracks)" value="5"`,
		`name="recruit_unit" value="riders" selected="true"`, `name="orders" description`} {
		if !strings.Contains(b.String(), want) {
			t.Fatalf("form lacks %s:\n%s", want, b.String())
		}
	}
	q = url.Values{"rhex": {`"><b>`}, "orders": {"<i>"}}
	b.Reset()
	OrderFields(&b, q, w, loadout)
	if strings.Contains(b.String(), "<b>") || strings.Contains(b.String(), "<i>") {
		t.Fatal("the form echoed its input")
	}
	if _, problem := ReadOrders(q, w); problem == "" {
		t.Fatal("bad input was read")
	}
}
