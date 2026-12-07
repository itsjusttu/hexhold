package engine

import "testing"

func TestBuiltInTypesFitTheBudget(t *testing.T) {
	rs := NewRuleset()
	for id := 0; id < rs.NumUnits(); id++ {
		u, _ := rs.Unit(id)
		if err := CheckUnit(u); err != nil {
			t.Errorf("%s: %s", u.Name, err.Error())
		}
		if id < NumClasses && u.Class != id {
			t.Errorf("%s: neutral guards need unit id %d to be of class %d", u.Name, id, id)
		}
	}
	for _, id := range []int{Farm, Tower, Barracks} {
		b, _ := rs.Building(id)
		if err := CheckBuilding(b); err != nil {
			t.Errorf("%s: %s", b.Name, err.Error())
		}
	}
}

func TestUnitBudget(t *testing.T) {
	cases := []struct {
		name string
		unit UnitType
		ok   bool
	}{
		{"on budget", UnitType{"Pikeman", Spear, 10, 22, 16}, true},
		{"under budget", UnitType{"Recruit", Spear, 5, 5, 10}, true},
		{"one point over", UnitType{"Titan", Spear, 17, 16, 16}, false},
		{"glass cannon", UnitType{"Cannon", Archer, 25, 7, 16}, false},
		{"pure wall", UnitType{"Wall", Spear, 7, 25, 16}, false},
		{"too cheap", UnitType{"Swarm", Rider, 7, 7, 7}, false},
		{"too dear", UnitType{"Dragon", Rider, 41, 41, 41}, false},
		{"bad class", UnitType{"Ghost", NumClasses, 10, 10, 10}, false},
		{"no name", UnitType{"", Spear, 10, 10, 10}, false},
		{"markup in name", UnitType{"<b>x</b>", Spear, 10, 10, 10}, false},
		{"long name", UnitType{"abcdefghijklmnopqrstuvwxy", Spear, 10, 10, 10}, false},
	}
	for _, c := range cases {
		if err := CheckUnit(c.unit); (err == nil) != c.ok {
			t.Errorf("%s: error = %v, want ok = %v", c.name, err, c.ok)
		}
	}
}

func TestBuildingBudget(t *testing.T) {
	cases := []struct {
		name     string
		building BuildingType
		ok       bool
	}{
		{"on budget", BuildingType{Name: "Bastion", Cost: 125, DefensePct: 75, Income: 5}, true},
		{"one over", BuildingType{Name: "Bastion", Cost: 124, DefensePct: 75, Income: 5}, false},
		{"barracks counts", BuildingType{Name: "Camp", Cost: 59, Barracks: true}, false},
		{"too much defense", BuildingType{Name: "Rampart", Cost: 300, DefensePct: 76}, false},
		{"too much income", BuildingType{Name: "Mint", Cost: 300, Income: 13}, false},
		{"negative", BuildingType{Name: "Pit", Cost: 40, DefensePct: -10, Income: 5}, false},
		{"useless", BuildingType{Name: "Statue", Cost: 40}, false},
		{"too cheap", BuildingType{Name: "Hut", Cost: 39, Income: 1}, false},
	}
	for _, c := range cases {
		if err := CheckBuilding(c.building); (err == nil) != c.ok {
			t.Errorf("%s: error = %v, want ok = %v", c.name, err, c.ok)
		}
	}
}

func TestAddedTypesGetNewIDs(t *testing.T) {
	rs := NewRuleset()
	id, err := rs.AddUnit(UnitType{"Pikeman", Spear, 10, 22, 16})
	if err != nil || id != NumClasses {
		t.Fatalf("AddUnit = %d, %v", id, err)
	}
	if u, ok := rs.Unit(id); !ok || u.Name != "Pikeman" {
		t.Fatalf("Unit(%d) = %v, %v", id, u, ok)
	}
	id, err = rs.AddBuilding(BuildingType{Name: "Bastion", Cost: 125, DefensePct: 75, Income: 5})
	if err != nil || id != Barracks+1 {
		t.Fatalf("AddBuilding = %d, %v", id, err)
	}
	if _, err := rs.AddUnit(UnitType{"Titan", Spear, 99, 99, 16}); err == nil {
		t.Fatal("an over-budget unit was added")
	}
	if rs.NumUnits() != NumClasses+1 {
		t.Fatalf("NumUnits = %d", rs.NumUnits())
	}
}

func TestEveryClassBeatsExactlyOne(t *testing.T) {
	if beats(Spear) != Rider || beats(Rider) != Archer || beats(Archer) != Spear {
		t.Fatal("the counter cycle is wrong")
	}
}
