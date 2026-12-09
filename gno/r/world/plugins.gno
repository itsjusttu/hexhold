package world

import (
	"chain"
	"strconv"
	"strings"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
)

// Plugins add unit and building types to the world. A plugin is a realm that
// calls RegisterUnit or RegisterBuilding, usually from its init. It hands over
// data only, a stat block, which the engine checks against its balance budget
// and rejects when it is over. No plugin code runs while turns resolve. A type
// keeps its id for good, so every old replay still recomputes.

// pluginTypes is how many types one plugin may add.
const pluginTypes = 4

var classWords = [engine.NumClasses]string{"spear", "rider", "archer"}

// addition records which plugin added a type.
type addition struct {
	plugin string
	unit   bool
	id     int
}

var additions []addition

// RegisterUnit adds a unit type and returns its id. Players pick it with
// JoinWith. The budget: attack + defense at most 2 x cost, each at least
// cost / 2, cost 8 to 40.
func RegisterUnit(cur realm, name string, class, attack, defense, cost int) int {
	path := plugin(cur, name)
	id, err := rules.AddUnit(engine.UnitType{Name: name, Class: class, Attack: attack, Defense: defense, Cost: cost})
	if err != nil {
		panic(err.Error())
	}
	additions = append(additions, addition{plugin: path, unit: true, id: id})
	chain.Emit("UnitAdded", "plugin", path, "id", strconv.Itoa(id), "name", name)
	return id
}

// RegisterBuilding adds a building type and returns its id. Players build it
// with an order "B:hex:id". The budget: defense percent + 10 x income, plus 60
// for a barracks, at most the cost; cost 40 to 300.
func RegisterBuilding(cur realm, name string, cost, defensePct, income int, barracks bool) int {
	path := plugin(cur, name)
	id, err := rules.AddBuilding(engine.BuildingType{Name: name, Cost: cost, DefensePct: defensePct, Income: income, Barracks: barracks})
	if err != nil {
		panic(err.Error())
	}
	additions = append(additions, addition{plugin: path, id: id})
	chain.Emit("BuildingAdded", "plugin", path, "id", strconv.Itoa(id), "name", name)
	return id
}

// plugin checks that the caller is a realm with room for one more type, and
// that the name is new.
func plugin(cur realm, name string) string {
	caller := cur.Previous()
	if caller.IsUser() {
		panic("only a realm can add types: deploy a plugin realm that calls this from its init")
	}
	path := caller.PkgPath()
	n := 0
	for _, a := range additions {
		if a.plugin == path {
			n++
		}
	}
	if n >= pluginTypes {
		panic("a plugin may add at most " + strconv.Itoa(pluginTypes) + " types")
	}
	for id := 0; id < rules.NumUnits(); id++ {
		if u, _ := rules.Unit(id); strings.EqualFold(u.Name, name) {
			panic("a unit type is already called " + name)
		}
	}
	for id := 0; id < rules.NumBuildings(); id++ {
		if b, _ := rules.Building(id); strings.EqualFold(b.Name, name) {
			panic("a building type is already called " + name)
		}
	}
	return path
}

func addedBy(unit bool, id int) string {
	for _, a := range additions {
		if a.unit == unit && a.id == id {
			return a.plugin
		}
	}
	return ""
}

// Rules lists every unit and building type as JSON, built-in and added.
func Rules() string {
	var b strings.Builder
	b.WriteString(`{"units":[`)
	for id := 0; id < rules.NumUnits(); id++ {
		u, _ := rules.Unit(id)
		if id > 0 {
			b.WriteString(",")
		}
		b.WriteString(`{"id":` + strconv.Itoa(id) + `,"name":"` + u.Name + `","class":` + strconv.Itoa(u.Class) +
			`,"attack":` + strconv.Itoa(u.Attack) + `,"defense":` + strconv.Itoa(u.Defense) + `,"cost":` + strconv.Itoa(u.Cost) +
			`,"plugin":"` + addedBy(true, id) + `"}`)
	}
	b.WriteString(`],"buildings":[`)
	for id := 1; id < rules.NumBuildings(); id++ {
		bt, _ := rules.Building(id)
		if id > 1 {
			b.WriteString(",")
		}
		b.WriteString(`{"id":` + strconv.Itoa(id) + `,"name":"` + bt.Name + `","cost":` + strconv.Itoa(bt.Cost) +
			`,"defense":` + strconv.Itoa(bt.DefensePct) + `,"income":` + strconv.Itoa(bt.Income) +
			`,"barracks":` + strconv.FormatBool(bt.Barracks) + `,"plugin":"` + addedBy(false, id) + `"}`)
	}
	b.WriteString("]}")
	return b.String()
}

func pluginsPage() string {
	var b strings.Builder
	b.WriteString("# Plugins\n\n[Back to the map](" + webPath + ")\n\n")
	b.WriteString("Any realm can add unit and building types to this world by calling `RegisterUnit` or `RegisterBuilding`, " +
		"usually from its `init`. A plugin sends a stat block, never code: the engine checks it against a balance budget " +
		"and rejects it if it is over, and no plugin code runs while turns resolve. Each plugin may add " +
		strconv.Itoa(pluginTypes) + " types.\n\n")

	b.WriteString("## Units\n\nBudget: attack + defense at most 2 × cost, each at least cost / 2. " +
		"Pick one type per class when you join with [JoinWith](" + webPath + "$help&func=JoinWith).\n\n")
	b.WriteString("| Id | Name | Class | Attack | Defense | Cost | Budget used | Added by |\n|---:|---|---|---:|---:|---:|---:|---|\n")
	for id := 0; id < rules.NumUnits(); id++ {
		u, _ := rules.Unit(id)
		b.WriteString("| " + strconv.Itoa(id) + " | " + u.Name + " | " + classWords[u.Class] + " | " + strconv.Itoa(u.Attack) + " | " +
			strconv.Itoa(u.Defense) + " | " + strconv.Itoa(u.Cost) + " | " + strconv.Itoa(u.Attack+u.Defense) + " of " +
			strconv.Itoa(2*u.Cost) + " | " + source(addedBy(true, id)) + " |\n")
	}

	b.WriteString("\n## Buildings\n\nBudget: defense % + 10 × income, plus 60 for a barracks, at most the cost. " +
		"Build one with the order `B:hex:id`; in the [order helper](" + webPath + ":orders) add `&orders=B:hex:id` to the page address.\n\n")
	b.WriteString("| Id | Name | Cost | Defense | Income | Recruits | Budget used | Added by |\n|---:|---|---:|---:|---:|---|---:|---|\n")
	for id := engine.Farm; id < rules.NumBuildings(); id++ {
		bt, _ := rules.Building(id)
		value := bt.DefensePct + 10*bt.Income
		recruits := "no"
		if bt.Barracks {
			value += 60
			recruits = "yes"
		}
		b.WriteString("| " + strconv.Itoa(id) + " | " + bt.Name + " | " + strconv.Itoa(bt.Cost) + " | +" + strconv.Itoa(bt.DefensePct) + "% | " +
			strconv.Itoa(bt.Income) + " | " + recruits + " | " + strconv.Itoa(value) + " of " + strconv.Itoa(bt.Cost) + " | " +
			source(addedBy(false, id)) + " |\n")
	}
	return b.String()
}

func source(path string) string {
	if path == "" {
		return "built in"
	}
	parts := strings.Split(path, "/")
	name := parts[len(parts)-1]
	if len(parts) > 1 {
		name = parts[len(parts)-2] + "/" + name
	}
	return "[" + name + "](" + strings.TrimPrefix(path, "gno.land") + ")"
}
