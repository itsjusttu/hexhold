package world

import (
	"strconv"
	"strings"
	"testing"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/pages/v1"
)

func propose(cur realm, a address, to int) string {
	testing.SetRealm(testing.NewUserRealm(a))
	return Propose(cross(cur), to)
}

func cancel(cur realm, a address, other int) string {
	testing.SetRealm(testing.NewUserRealm(a))
	return Cancel(cross(cur), other)
}

func TestATreatyNeedsBothSides(cur realm, t *testing.T) {
	fresh(cur, 10)
	a, b := join(cur, t, alice), join(cur, t, bob)
	if got := propose(cur, alice, b); !strings.Contains(got, "offer sent") {
		t.Fatal(got)
	}
	panics(t, "already made", func() { propose(cur, alice, b) })
	panics(t, "no such other player", func() { propose(cur, alice, a) })
	if len(current.treaties) != 0 {
		t.Fatal("one offer made a treaty")
	}
	if got := propose(cur, bob, a); !strings.Contains(got, "signed; it binds from turn 2") {
		t.Fatal(got)
	}
	if len(current.offers) != 0 || len(current.partners(a)) != 1 {
		t.Fatalf("offers %v, treaties %v", current.offers, current.treaties)
	}
	panics(t, "already have a treaty", func() { propose(cur, bob, a) })

	if got := cancel(cur, bob, a); !strings.Contains(got, "ends after turn 3") {
		t.Fatal(got)
	}
	panics(t, "already ends", func() { cancel(cur, alice, b) })
	for i := 0; i < 5; i++ {
		nextEpoch()
	}
	crankAll(cur)
	if len(current.treaties) != 0 {
		t.Fatal("the treaty outlived its notice")
	}
	if len(current.breaches) != 0 {
		t.Fatal("nobody broke anything")
	}
}

// neighbours fills the map with players and returns two of them whose land
// touches: p's spears stand on hex from, next to hex to, which q holds.
func neighbours(cur realm, t *testing.T) (p, q, from, to int, pa, qa address) {
	var who []address
	for i := 0; i < mapConfig.MaxPlayers; i++ {
		a := user("n" + strconv.Itoa(i))
		join(cur, t, a)
		who = append(who, a)
	}
	w := current.world
	for i := 0; i < w.NumTiles(); i++ {
		p := w.Tile(i).Owner
		if p == 0 || w.Tile(i).Units[engine.Spear] == 0 {
			continue
		}
		for d := 0; d < engine.NumDirs; d++ {
			n := w.Neighbor(i, d)
			if n >= 0 && w.Tile(n).Owner > 0 && w.Tile(n).Owner != p && w.Tile(n).Terrain != engine.Mountain {
				q := w.Tile(n).Owner
				return p, q, i, n, who[p-1], who[q-1]
			}
		}
	}
	t.Fatal("no two players are neighbours")
	return
}

// A march onto a partner's hex breaks the treaty and marks the breaker, but
// orders sealed before the treaty was signed do not count.
func TestMarchingOnAPartnerBreaksTheTreaty(cur realm, t *testing.T) {
	fresh(cur, 10)
	p, q, from, to, pa, qa := neighbours(cur, t)
	attack := "M:" + strconv.Itoa(from) + ":" + strconv.Itoa(to) + ":1:0:0"
	// Turn 1's march asks for more spears than p has, so the engine refuses
	// it and the hex is still q's in turn 2.
	early := "M:" + strconv.Itoa(from) + ":" + strconv.Itoa(to) + ":99:0:0"
	salt := "saltsalt"

	play(cur, pa, 1, Commitment(1, p, early, salt), "", "") // sealed before the treaty
	propose(cur, pa, q)
	propose(cur, qa, p) // binds from turn 2
	nextEpoch()
	play(cur, pa, 2, Commitment(2, p, attack, salt), early, salt)
	nextEpoch()
	play(cur, pa, 3, "", attack, salt)
	crankAll(cur) // turn 1
	if len(current.breaches) != 0 || len(current.treaties) != 1 {
		t.Fatalf("turn 1 was sealed before the treaty: breaches %v", current.breaches)
	}
	nextEpoch()
	crankAll(cur) // turn 2
	if len(current.breaches) != 1 || len(current.treaties) != 0 {
		t.Fatalf("breaches %v, treaties %v", current.breaches, current.treaties)
	}
	br := current.breaches[0]
	if br.Player != p || br.Victim != q || br.Turn != 2 || current.broken(p) != 1 {
		t.Fatalf("breach %+v", br)
	}
	for _, page := range []string{Render(""), Render("turn/2"), Render("player/" + strconv.Itoa(p))} {
		if !strings.Contains(page, "broke") {
			t.Fatal(page)
		}
	}
	if !strings.Contains(Status(), `"breaches":[[`+strconv.Itoa(p)+","+strconv.Itoa(q)+",2]]") {
		t.Fatal(Status())
	}
}

// House bots answer offers in the crank: they sign up to two treaties, and
// none with a player who has broken one.
func TestHouseBotsAnswerOffers(cur realm, t *testing.T) {
	freshWithBots(cur, 10, 3)
	a := join(cur, t, alice)
	b := join(cur, t, bob)
	if got := propose(cur, alice, 1); !strings.Contains(got, "answers when the next turn is resolved") {
		t.Fatal(got)
	}
	propose(cur, bob, 1)
	current.breaches = append(current.breaches, pages.Breach{Player: b, Victim: 2, Turn: 0, By: bob}) // bob has a past
	nextEpoch()
	nextEpoch()
	crankAll(cur)
	if p := current.partners(1); len(p) != 1 || p[0] != a {
		t.Fatalf("bot 1's partners: %v", p)
	}
	if len(current.offers) != 0 {
		t.Fatalf("unanswered offers: %v", current.offers)
	}
}

// When a newcomer takes a seat, its treaties and offers end with it.
func TestASeatChangingHandsEndsItsTreaties(cur realm, t *testing.T) {
	freshWithBots(cur, 10, 2)
	current.treaties = []pages.Treaty{{A: 1, B: 2, From: 1}}
	current.offers = []pages.Offer{{From: 2, To: 1}}
	current.forget(1)
	if len(current.treaties) != 0 || len(current.offers) != 0 {
		t.Fatalf("treaties %v, offers %v", current.treaties, current.offers)
	}
}
