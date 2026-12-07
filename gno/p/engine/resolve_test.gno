package engine

import (
	"strconv"
	"testing"
)

// The tests below play on a flat map: radius 3, every hex a neutral empty
// plain, two or three players who hold nothing until a test gives it to them.
// Named hexes, west to east on the middle row:
const (
	west = 15 // (-3, 0)
	left = 16 // (-2, 0)
	mid  = 17 // (-1, 0)
	core = 18 // ( 0, 0)
	east = 19 // ( 1, 0)
	far  = 20 // ( 2, 0)
)

func flat(t *testing.T, players int) *World {
	w := newWorld(t, 3, 4, "flat")
	for i := 0; i < w.NumTiles(); i++ {
		w.data[w.tileOff(i)+offTerrain] = Plain
		w.setUnits(i, Units{})
	}
	for p := 1; p <= players; p++ {
		w.data[offNumPlayers] = byte(p)
		o := w.playerOff(p)
		w.put32(o+offGold, 1000)
		for c := 0; c < NumClasses; c++ {
			w.data[o+offLoadout+c] = byte(c)
		}
	}
	return w
}

func put(w *World, i, owner int, u Units) {
	w.setOwner(i, owner)
	w.setUnits(i, u)
}

// play resolves the next epoch with one order text per player.
func play(t *testing.T, w *World, orders ...string) []Event {
	turn := Turn{Epoch: w.Epoch() + 1, Seed: []byte("seed")}
	for i, text := range orders {
		parsed, err := ParseOrders(text)
		if err != nil {
			t.Fatal(err.Error())
		}
		if len(parsed) > 0 {
			turn.Orders = append(turn.Orders, PlayerOrders{Player: i + 1, Orders: parsed})
		}
	}
	events, err := w.Resolve(turn)
	if err != nil {
		t.Fatal(err.Error())
	}
	checkTotals(t, w)
	return events
}

func find(events []Event, kind int) (Event, bool) {
	for _, e := range events {
		if e.Kind == kind {
			return e, true
		}
	}
	return Event{}, false
}

func must(t *testing.T, events []Event, kind int) Event {
	e, ok := find(events, kind)
	if !ok {
		t.Fatalf("no event of kind %d in %v", kind, events)
	}
	return e
}

func expect(t *testing.T, w *World, i, owner int, u Units) {
	tile := w.Tile(i)
	if tile.Owner != owner || tile.Units != u {
		t.Fatalf("hex %d: owner %d units %v, want owner %d units %v", i, tile.Owner, tile.Units, owner, u)
	}
}

// survivors is the rule: the winner loses the share equal to the runner-up's
// strength, rounded up.
func survivors(n, won, second int) int { return (n*(won-second) + won - 1) / won }

func TestFlatMapIsWhatTheTestsAssume(t *testing.T) {
	w := flat(t, 2)
	for i, q := range []int{-3, -2, -1, 0, 1, 2} {
		if Index(3, q, 0) != west+i {
			t.Fatalf("hex (%d,0) is %d", q, Index(3, q, 0))
		}
	}
	checkTotals(t, w)
}

func TestMarchClaimsEmptyLand(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{5, 0, 0})
	events := play(t, w, "M:16:17:3:0:0")
	expect(t, w, left, 1, Units{2, 0, 0})
	expect(t, w, mid, 1, Units{3, 0, 0})
	if e := must(t, events, EvDeparted); e.From != left || e.Tile != mid || e.Units != (Units{3, 0, 0}) {
		t.Fatalf("departed = %v", e)
	}
	if e := must(t, events, EvCaptured); e.Player != 1 || e.Prev != 0 || e.Tile != mid {
		t.Fatalf("captured = %v", e)
	}
	if _, fought := find(events, EvBattle); fought {
		t.Fatal("claiming empty land is not a battle")
	}
}

func TestTwoMarchesOneWayAreOneArmy(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{5, 5, 0})
	events := play(t, w, "M:16:17:2:0:0;M:16:17:1:4:0")
	expect(t, w, mid, 1, Units{3, 4, 0})
	captures := 0
	for _, e := range events {
		if e.Kind == EvCaptured {
			captures++
		}
	}
	if captures != 1 {
		t.Fatalf("%d captures", captures)
	}
}

func TestReinforce(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{5, 0, 0})
	put(w, mid, 1, Units{0, 2, 0})
	events := play(t, w, "M:16:17:5:0:0")
	expect(t, w, left, 1, Units{})
	expect(t, w, mid, 1, Units{5, 2, 0})
	if e := must(t, events, EvReinforced); e.Tile != mid || e.Units != (Units{5, 0, 0}) {
		t.Fatalf("reinforced = %v", e)
	}
}

func TestUnitsMoveOneHexPerEpoch(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{4, 0, 0})
	events := play(t, w, "M:16:17:4:0:0;M:17:18:4:0:0")
	expect(t, w, mid, 1, Units{4, 0, 0})
	if e := must(t, events, EvRejected); e.Order != 1 {
		t.Fatalf("rejected = %v", e)
	}
}

func TestRecruit(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{})
	w.setBuilding(left, Barracks)
	income := w.Player(1).Income
	events := play(t, w, "R:16:1:3")
	expect(t, w, left, 1, Units{0, 3, 0})
	if e := must(t, events, EvRecruited); e.Gold != 48 {
		t.Fatalf("three riders cost %d", e.Gold)
	}
	// One epoch of income is paid before the order runs.
	if got := w.Player(1).Gold; got != 1000+income-48 {
		t.Fatalf("gold = %d, want %d", got, 1000+income-48)
	}
}

func TestRecruitUsesTheLoadout(t *testing.T) {
	w := flat(t, 2)
	id, err := w.Rules().AddUnit(UnitType{"Pikeman", Spear, 10, 22, 16})
	if err != nil {
		t.Fatal(err.Error())
	}
	w.data[w.playerOff(1)+offLoadout+Spear] = byte(id)
	put(w, left, 1, Units{})
	w.setBuilding(left, Keep)
	if e := must(t, play(t, w, "R:16:0:2"), EvRecruited); e.Gold != 32 {
		t.Fatalf("two pikemen cost %d", e.Gold)
	}
	if u := w.unitOf(1, Spear); u.Name != "Pikeman" {
		t.Fatalf("unit = %s", u.Name)
	}
	if u := w.unitOf(0, Spear); u.Name != "Spearman" {
		t.Fatalf("neutral unit = %s", u.Name)
	}
}

func TestBuildRaisesIncome(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{})
	before := w.Player(1).Income
	events := play(t, w, "B:16:2")
	if w.Tile(left).Building != Farm || w.Player(1).Income != before+6 {
		t.Fatalf("income %d -> %d", before, w.Player(1).Income)
	}
	if e := must(t, events, EvBuilt); e.Building != Farm || e.Gold != 60 {
		t.Fatalf("built = %v", e)
	}
}

func TestImpossibleOrdersAreSkippedWithAReason(t *testing.T) {
	cases := []struct{ order, reason string }{
		{"R:999:0:1", "no such hex"},
		{"R:20:0:1", "the hex is not yours"},
		{"R:17:0:1", "units are recruited at a keep or barracks"},
		{"R:16:0:200", "not enough gold"},
		{"R:16:0:9999", "the hex cannot hold that many"},
		{"B:16:2", "the hex already has a building"},
		{"B:17:0", "that cannot be built"},
		{"B:17:1", "that cannot be built"},
		{"B:17:99", "that cannot be built"},
		{"M:16:18:1:0:0", "units march one hex at a time"},
		{"M:16:999:1:0:0", "units march one hex at a time"},
		{"M:16:15:1:0:0", "mountains cannot be crossed"},
		{"M:16:17:6:0:0", "not enough units on the hex"},
		{"M:16:17:0:1:0", "not enough units on the hex"},
	}
	for _, c := range cases {
		w := flat(t, 2)
		w.data[w.tileOff(west)+offTerrain] = Mountain
		put(w, left, 1, Units{5, 0, 0})
		w.setBuilding(left, Keep)
		put(w, mid, 1, Units{})
		before := w.Player(1)
		e := must(t, play(t, w, c.order), EvRejected)
		if e.Reason != c.reason {
			t.Errorf("%s: reason %q, want %q", c.order, e.Reason, c.reason)
		}
		if w.Player(1).Gold != before.Gold+before.Income {
			t.Errorf("%s: a skipped order cost gold", c.order)
		}
		expect(t, w, left, 1, Units{5, 0, 0})
	}
}

func TestNotEnoughGoldToBuild(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{})
	w.spend(1, w.Player(1).Gold)
	if e := must(t, play(t, w, "B:16:4"), EvRejected); e.Reason != "not enough gold" {
		t.Fatalf("reason = %q", e.Reason)
	}
}

func TestAttackerTakesTheHex(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{40, 0, 0})
	put(w, mid, 2, Units{5, 0, 0})
	w.setBuilding(mid, Keep)
	events := play(t, w, "M:16:17:40:0:0")

	e := must(t, events, EvBattle)
	def, att := e.Sides[0], e.Sides[1]
	if !def.Defending || def.Player != 2 || att.Defending || att.Player != 1 {
		t.Fatalf("sides = %v", e.Sides)
	}
	if def.Power != 5*12*100*def.Luck/100*150/100 {
		t.Fatalf("defender power = %d with luck %d", def.Power, def.Luck)
	}
	if att.Power != 40*8*100*att.Luck/100 {
		t.Fatalf("attacker power = %d with luck %d", att.Power, att.Luck)
	}
	left40 := Units{survivors(40, att.Power, def.Power), 0, 0}
	expect(t, w, mid, 1, left40)
	if att.After != left40 || def.After != (Units{}) {
		t.Fatalf("after = %v / %v", att.After, def.After)
	}
	if w.Tile(mid).Building != NoBuilding {
		t.Fatal("a captured keep must be destroyed")
	}
	if c := must(t, events, EvCaptured); c.Prev != 2 || c.Player != 1 {
		t.Fatalf("captured = %v", c)
	}
}

func TestOtherBuildingsSurviveCapture(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{9, 0, 0})
	put(w, mid, 2, Units{})
	w.setBuilding(mid, Farm)
	before := w.Player(2).Income
	events := play(t, w, "M:16:17:9:0:0")
	if _, fought := find(events, EvBattle); fought {
		t.Fatal("an undefended hex falls without a battle")
	}
	if w.Tile(mid).Building != Farm || w.Tile(mid).Owner != 1 || w.Player(2).Income != before-8 {
		t.Fatalf("tile = %v", w.Tile(mid))
	}
}

func TestTerrainAndTowerHelpTheDefender(t *testing.T) {
	for _, c := range []struct {
		terrain, building, bonus int
	}{
		{Plain, NoBuilding, 0},
		{Forest, NoBuilding, 25},
		{Hill, NoBuilding, 50},
		{Hill, Tower, 100},
	} {
		w := flat(t, 2)
		w.data[w.tileOff(mid)+offTerrain] = byte(c.terrain)
		put(w, left, 1, Units{10, 0, 0})
		put(w, mid, 2, Units{10, 0, 0})
		w.setBuilding(mid, c.building)
		def := must(t, play(t, w, "M:16:17:10:0:0"), EvBattle).Sides[0]
		if want := 10 * 12 * 100 * def.Luck / 100 * (100 + c.bonus) / 100; def.Power != want {
			t.Errorf("terrain %d building %d: power %d, want %d", c.terrain, c.building, def.Power, want)
		}
		// Equal numbers never beat a defender, whatever the luck.
		if w.Tile(mid).Owner != 2 {
			t.Errorf("terrain %d: the defender lost an even fight", c.terrain)
		}
	}
}

func TestCountersDecide(t *testing.T) {
	// The same gold spent: archers (12) against spearmen (10).
	w := flat(t, 2)
	put(w, left, 1, Units{0, 0, 30})
	put(w, mid, 2, Units{36, 0, 0})
	att := must(t, play(t, w, "M:16:17:0:0:30"), EvBattle).Sides[1]
	if want := 30 * 14 * 150 * att.Luck / 100; att.Power != want {
		t.Fatalf("countering archers have power %d, want %d", att.Power, want)
	}
}

func TestCounterBonusIsProportional(t *testing.T) {
	w := flat(t, 2)
	sides := []Side{
		{Player: 1, Before: Units{10, 0, 0}},
		{Player: 2, Before: Units{0, 5, 5}},
	}
	// Half of the enemy are riders, so spearmen get half of the 50% bonus.
	if got := w.strength(sides, 0); got != 10*8*125 {
		t.Fatalf("strength = %d, want 10000", got)
	}
}

func TestEqualPowerDestroysBoth(t *testing.T) {
	w := flat(t, 2)
	sides := []Side{
		{Player: 1, Before: Units{10, 0, 0}},
		{Player: 2, Before: Units{10, 0, 0}},
	}
	// Find a seed that gives both sides the same luck.
	for s := 0; s < 1000; s++ {
		seed := []byte(strconv.Itoa(s))
		if w.fight(sides, mid, 0, seed, 1) < 0 {
			if sides[0].Luck != sides[1].Luck || sides[0].After != (Units{}) || sides[1].After != (Units{}) {
				t.Fatalf("sides = %v", sides)
			}
			return
		}
	}
	t.Fatal("no tie in 1000 seeds")
}

func TestLuckStaysInRange(t *testing.T) {
	w := flat(t, 2)
	low, high := 1000, 0
	for s := 0; s < 400; s++ {
		sides := []Side{{Player: 1, Before: Units{1, 0, 0}}, {Player: 2, Before: Units{1, 0, 0}}}
		w.fight(sides, mid, 0, []byte(strconv.Itoa(s)), 1)
		for _, side := range sides {
			if side.Luck < low {
				low = side.Luck
			}
			if side.Luck > high {
				high = side.Luck
			}
		}
	}
	if low != 90 || high != 110 {
		t.Fatalf("luck ranged from %d to %d", low, high)
	}
}

func TestThreeSidesStrongestMinusSecond(t *testing.T) {
	w := flat(t, 3)
	put(w, left, 1, Units{50, 0, 0})
	put(w, core, 2, Units{20, 0, 0})
	put(w, mid, 3, Units{8, 0, 0})
	e := must(t, play(t, w, "M:16:17:50:0:0", "M:18:17:20:0:0"), EvBattle)
	if len(e.Sides) != 3 {
		t.Fatalf("%d sides", len(e.Sides))
	}
	var won, second Side
	for _, s := range e.Sides {
		if s.Power > won.Power {
			won, second = s, won
		} else if s.Power > second.Power {
			second = s
		}
	}
	if won.Player != 1 || second.Player != 2 {
		t.Fatalf("sides = %v", e.Sides)
	}
	expect(t, w, mid, 1, Units{survivors(50, won.Power, second.Power), 0, 0})
}

func TestDefenderPlusReinforcementsIsOneSide(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{10, 0, 0})
	put(w, mid, 1, Units{10, 0, 0})
	put(w, core, 2, Units{15, 0, 0})
	e := must(t, play(t, w, "M:16:17:10:0:0", "M:18:17:15:0:0"), EvBattle)
	if len(e.Sides) != 2 || e.Sides[0].Before != (Units{20, 0, 0}) || !e.Sides[0].Defending {
		t.Fatalf("sides = %v", e.Sides)
	}
	if w.Tile(mid).Owner != 1 {
		t.Fatal("the reinforced defender should hold")
	}
}

func TestNeutralGuardsDefend(t *testing.T) {
	w := flat(t, 2)
	w.setUnits(mid, Units{5, 0, 0})
	put(w, left, 1, Units{30, 0, 0})
	e := must(t, play(t, w, "M:16:17:30:0:0"), EvBattle)
	if e.Sides[0].Player != 0 || !e.Sides[0].Defending {
		t.Fatalf("sides = %v", e.Sides)
	}
	if w.Tile(mid).Owner != 1 {
		t.Fatal("30 spearmen should beat 5 guards")
	}
}

func TestArmiesThatSwapHexesClash(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{30, 0, 0})
	put(w, mid, 2, Units{10, 0, 0})
	events := play(t, w, "M:16:17:30:0:0", "M:17:16:10:0:0")
	e := must(t, events, EvClash)
	a, b := e.Sides[0], e.Sides[1]
	if a.Player != 1 || b.Player != 2 || a.Defending || b.Defending {
		t.Fatalf("clash = %v", e.Sides)
	}
	if _, fought := find(events, EvBattle); fought {
		t.Fatal("the winner marches on into an empty hex")
	}
	expect(t, w, mid, 1, Units{survivors(30, a.Power, b.Power), 0, 0})
	expect(t, w, left, 1, Units{})
}

func TestClashTieLeavesBothHexes(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{10, 0, 0})
	put(w, mid, 2, Units{10, 0, 0})
	for s := 0; s < 1000; s++ {
		copyW, _ := Load(w.Bytes(), w.Rules())
		orders1, _ := ParseOrders("M:16:17:10:0:0")
		orders2, _ := ParseOrders("M:17:16:10:0:0")
		events, err := copyW.Resolve(Turn{
			Epoch:  1,
			Seed:   []byte(strconv.Itoa(s)),
			Orders: []PlayerOrders{{1, orders1}, {2, orders2}},
		})
		if err != nil {
			t.Fatal(err.Error())
		}
		e := must(t, events, EvClash)
		if e.Sides[0].Power != e.Sides[1].Power {
			continue
		}
		expect(t, copyW, left, 1, Units{})
		expect(t, copyW, mid, 2, Units{})
		return
	}
	t.Fatal("no tie in 1000 seeds")
}

func TestOwnArmiesPassEachOther(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{3, 0, 0})
	put(w, mid, 1, Units{0, 4, 0})
	events := play(t, w, "M:16:17:3:0:0;M:17:16:0:4:0")
	if _, clashed := find(events, EvClash); clashed {
		t.Fatal("a player cannot clash with themselves")
	}
	expect(t, w, left, 1, Units{0, 4, 0})
	expect(t, w, mid, 1, Units{3, 0, 0})
}

func TestForfeitCostsAQuarterOfTheGold(t *testing.T) {
	w := flat(t, 2)
	events, err := w.Resolve(Turn{Epoch: 1, Seed: []byte("s"), Forfeits: []int{2}})
	if err != nil {
		t.Fatal(err.Error())
	}
	if e := must(t, events, EvForfeit); e.Player != 2 || e.Gold != 250 {
		t.Fatalf("forfeit = %v", e)
	}
	if w.Player(2).Gold != 750 || w.Player(1).Gold != 1000 {
		t.Fatalf("gold = %d / %d", w.Player(1).Gold, w.Player(2).Gold)
	}
}

func TestIncomeAccruesOverSkippedEpochs(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{})
	w.setBuilding(left, Farm)
	pl := w.Player(1)
	before := w.Bytes()
	if _, err := w.Resolve(Turn{Epoch: 100, Seed: []byte("s")}); err != nil {
		t.Fatal(err.Error())
	}
	got := w.Player(1)
	if got.Gold != pl.Gold+100*8 || got.Score != pl.Score+100 {
		t.Fatalf("gold %d score %d", got.Gold, got.Score)
	}
	// Skipping epochs writes nothing but the epoch number.
	after := w.Bytes()
	for i := range after {
		if after[i] != before[i] && (i < offEpoch || i >= offSeed) {
			t.Fatalf("byte %d changed", i)
		}
	}
}

// Players who sent nothing are not forfeits: only the listed players pay.
func TestSilentPlayersPayNoPenalty(t *testing.T) {
	w := flat(t, 3)
	put(w, left, 1, Units{})
	put(w, core, 2, Units{})
	put(w, far, 3, Units{})
	income := w.Player(1).Income
	events, err := w.Resolve(Turn{Epoch: 1, Seed: []byte("s"), Forfeits: []int{2}})
	if err != nil {
		t.Fatal(err.Error())
	}
	if len(events) != 1 {
		t.Fatalf("events = %v", events)
	}
	for _, p := range []int{1, 3} {
		if got := w.Player(p).Gold; got != 1000+income {
			t.Fatalf("player %d sent nothing and has %d gold", p, got)
		}
	}
	if got := w.Player(2).Gold; got != (1000+income)*75/100+1 && got != (1000+income)*75/100 {
		t.Fatalf("the forfeit has %d gold", got)
	}
}

func TestUpkeepGrowsWithTheRealm(t *testing.T) {
	w := flat(t, 2)
	w.data[offFreeHexes] = 4
	w.data[offUpkeep] = 8
	for i := 0; i < 4; i++ {
		put(w, i, 1, Units{})
	}
	if got := w.Player(1); got.Upkeep != 0 || got.Income != 8 {
		t.Fatalf("a small realm pays upkeep: %v", got)
	}
	for i := 4; i < 12; i++ {
		put(w, i, 1, Units{})
	}
	// 8 hexes over the free 4: 8*8/8 = 8 gold of an income of 24.
	got := w.Player(1)
	if got.Income != 24 || got.Upkeep != 8 {
		t.Fatalf("income %d upkeep %d", got.Income, got.Upkeep)
	}
	gold := got.Gold
	w.Resolve(Turn{Epoch: 10, Seed: []byte("s")})
	if after := w.Player(1).Gold; after != gold+10*16 {
		t.Fatalf("gold %d -> %d, want a net 16 per epoch", gold, after)
	}
	// Upkeep never takes more than three quarters of the income.
	for i := 12; i < 37; i++ {
		put(w, i, 1, Units{})
	}
	if got := w.Player(1); got.Upkeep != got.Income-got.Income/4 {
		t.Fatalf("income %d upkeep %d", got.Income, got.Upkeep)
	}
	checkTotals(t, w)
}

func TestUpkeepZeroIsOff(t *testing.T) {
	w := flat(t, 2)
	for i := 0; i < 37; i++ {
		put(w, i, 1, Units{})
	}
	if got := w.Player(1).Upkeep; got != 0 {
		t.Fatalf("upkeep = %d", got)
	}
}

func TestBeginRejectsBadTurns(t *testing.T) {
	w := flat(t, 2)
	w.Resolve(Turn{Epoch: 5})
	for name, turn := range map[string]Turn{
		"past epoch":       {Epoch: 5},
		"unknown player":   {Epoch: 6, Orders: []PlayerOrders{{Player: 3}}},
		"neutral player":   {Epoch: 6, Orders: []PlayerOrders{{Player: 0}}},
		"unsorted":         {Epoch: 6, Orders: []PlayerOrders{{Player: 2}, {Player: 1}}},
		"twice":            {Epoch: 6, Orders: []PlayerOrders{{Player: 1}, {Player: 1}}},
		"too many orders":  {Epoch: 6, Orders: []PlayerOrders{{Player: 1, Orders: make([]Order, MaxOrders+1)}}},
		"unknown forfeit":  {Epoch: 6, Forfeits: []int{7}},
		"repeated forfeit": {Epoch: 6, Forfeits: []int{1, 1}},
	} {
		if _, err := w.Begin(turn); err == nil {
			t.Errorf("%s: accepted", name)
		}
		if w.Epoch() != 5 {
			t.Fatalf("%s: a refused turn moved the world", name)
		}
	}
}

func TestStepDoesOneUnitAtATime(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{9, 0, 0})
	put(w, far, 2, Units{9, 0, 0})
	orders1, _ := ParseOrders("M:16:17:9:0:0")
	orders2, _ := ParseOrders("M:20:19:9:0:0")
	r, err := w.Begin(Turn{Epoch: 1, Orders: []PlayerOrders{{1, orders1}, {2, orders2}}})
	if err != nil {
		t.Fatal(err.Error())
	}
	// Two players' orders, then two destinations.
	for step := 1; step <= 4; step++ {
		if r.Done() {
			t.Fatalf("done after %d steps", step-1)
		}
		if len(w.Step(r, 1)) == 0 {
			t.Fatalf("step %d did nothing", step)
		}
	}
	if !r.Done() {
		t.Fatal("not done after the last unit of work")
	}
	if events := w.Step(r, 1); len(events) != 0 {
		t.Fatalf("a finished turn produced %v", events)
	}
}

func TestNothingElseChangesAWorldMidResolution(t *testing.T) {
	w := flat(t, 2)
	put(w, left, 1, Units{9, 0, 0})
	orders, _ := ParseOrders("M:16:17:9:0:0")
	r, err := w.Begin(Turn{Epoch: 1, Orders: []PlayerOrders{{1, orders}}})
	if err != nil {
		t.Fatal(err.Error())
	}
	w.Step(r, 1)
	if r.Done() || !w.Resolving() {
		t.Fatal("expected the turn to be half done")
	}
	if _, err := w.AddPlayer(basic); err == nil {
		t.Error("a player joined mid-resolution")
	}
	if err := w.Respawn(2); err == nil {
		t.Error("a player respawned mid-resolution")
	}
	if _, err := w.Begin(Turn{Epoch: 2}); err == nil {
		t.Error("a second turn began mid-resolution")
	}
	w.Step(r, 10)
	if !r.Done() || w.Resolving() {
		t.Fatal("the turn did not finish")
	}
	if _, err := w.Begin(Turn{Epoch: 2}); err != nil {
		t.Fatal(err.Error())
	}
	w.Step(r, 10)
	if !w.Resolving() {
		t.Fatal("a finished resolution unlocked the next one")
	}
}

func TestEmptyTurnIsDoneAtOnce(t *testing.T) {
	w := flat(t, 2)
	r, err := w.Begin(Turn{Epoch: 1})
	if err != nil {
		t.Fatal(err.Error())
	}
	w.Step(r, 1)
	if !r.Done() {
		t.Fatal("an empty turn needs more steps")
	}
}
