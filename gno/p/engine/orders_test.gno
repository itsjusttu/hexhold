package engine

import (
	"strings"
	"testing"
)

func TestOrdersRoundTrip(t *testing.T) {
	for _, text := range []string{
		"",
		"R:12:0:5",
		"B:0:3",
		"M:12:13:5:0:2",
		"R:1:2:9999;B:2:2;M:3:4:0:0:1",
	} {
		orders, err := ParseOrders(text)
		if err != nil {
			t.Fatalf("%q: %s", text, err.Error())
		}
		if got := FormatOrders(orders); got != text {
			t.Errorf("%q formatted back as %q", text, got)
		}
	}
}

func TestParsedFields(t *testing.T) {
	orders, err := ParseOrders("R:7:1:4;B:8:2;M:9:10:1:2:3")
	if err != nil {
		t.Fatal(err.Error())
	}
	r, b, m := orders[0], orders[1], orders[2]
	if r.Kind != OrderRecruit || r.Tile != 7 || r.Class != Rider || r.Count != 4 {
		t.Errorf("recruit = %v", r)
	}
	if b.Kind != OrderBuild || b.Tile != 8 || b.Building != Farm {
		t.Errorf("build = %v", b)
	}
	if m.Kind != OrderMarch || m.Tile != 9 || m.To != 10 || m.Units != (Units{1, 2, 3}) {
		t.Errorf("march = %v", m)
	}
}

func TestOrdersRejectOtherSpellings(t *testing.T) {
	for _, text := range []string{
		";", "R", "R:", "X:1:2", "RR:1:0:1",
		"R:1:0", "R:1:3:1", "R:1:0:0", "R:1:0:-1", "R:1:0:10000",
		"R:01:0:1", "R:+1:0:1", "R: 1:0:1", "R:1:0:1;", "r:1:0:1",
		"B:1", "B:1:2:3", "M:1:2:0:0:0", "M:1:2:1:1",
		strings.Repeat("B:1:2;", MaxOrders) + "B:1:2",
		strings.Repeat("9", 1000),
	} {
		if _, err := ParseOrders(text); err == nil {
			t.Errorf("accepted %q", text)
		}
	}
}
