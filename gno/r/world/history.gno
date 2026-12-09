package world

import (
	"chain"
	"strconv"
	"strings"

	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/engine/v2"
	"gno.land/p/g1gh6m2p48nrtdkp2l2yu295047vwek4cvxxcpnj/hexhold/view/v1"
)

// When a season ends the realm keeps its final world and who held each seat,
// and gives badges. A badge is soulbound: it is stored under the player's
// address, and no function moves or removes it.

// podium is how many places earn a badge. If no person reaches it, the
// best-placed person still gets one.
const podium = 3

type badge struct {
	owner  address
	season int
	rank   int
	score  int
}

var badges []badge

// ranking lists the players best first: by score, then hexes, then the
// lower number, the same order engine.Leader uses.
func ranking(w *engine.World) []int {
	ahead := func(p, q int) bool {
		a, b := w.Player(p), w.Player(q)
		return a.Score > b.Score || a.Score == b.Score && a.Tiles > b.Tiles
	}
	var ranks []int
	for p := 1; p <= w.NumPlayers(); p++ {
		i := len(ranks)
		ranks = append(ranks, p)
		for ; i > 0 && ahead(p, ranks[i-1]); i-- {
			ranks[i] = ranks[i-1]
		}
		ranks[i] = p
	}
	return ranks
}

// award gives the badges of a finished season.
func (s *season) award() {
	given := false
	for i, p := range ranking(s.world) {
		owner := s.seats[p-1].owner
		if owner == "" {
			continue
		}
		if i >= podium && given {
			return
		}
		badges = append(badges, badge{owner: owner, season: s.number, rank: i + 1, score: s.world.Player(p).Score})
		chain.Emit("BadgeAwarded", "season", strconv.Itoa(s.number), "owner", owner.String(), "rank", strconv.Itoa(i+1))
		given = true
		if i >= podium {
			return
		}
	}
}

func badgesOf(a address) []badge {
	var out []badge
	for _, bg := range badges {
		if bg.owner == a {
			out = append(out, bg)
		}
	}
	return out
}

func (bg badge) title() string {
	switch bg.rank {
	case 1:
		return "🏆 Champion"
	case 2:
		return "🥈 Second"
	case 3:
		return "🥉 Third"
	}
	return "🎖 Best person, " + ordinal(bg.rank)
}

func ordinal(n int) string {
	suffix := "th"
	switch {
	case n%100 >= 11 && n%100 <= 13:
	case n%10 == 1:
		suffix = "st"
	case n%10 == 2:
		suffix = "nd"
	case n%10 == 3:
		suffix = "rd"
	}
	return strconv.Itoa(n) + suffix
}

func badgeLine(bg badge) string {
	return bg.title() + " of [season " + strconv.Itoa(bg.season) + "](" + webPath + ":season/" + strconv.Itoa(bg.season) + "), " +
		strconv.Itoa(bg.score) + " points"
}

// owners lists who held each seat, "" for a house bot, in the form kept with
// a result.
func (s *season) owners() string {
	held := make([]string, len(s.seats))
	for i, st := range s.seats {
		held[i] = st.owner.String()
	}
	return strings.Join(held, ",")
}

func findResult(number int) (result, bool) {
	for _, r := range past {
		if r.number == number {
			return r, true
		}
	}
	return result{}, false
}

func seasonPage(number int) string {
	r, ok := findResult(number)
	if !ok {
		return "# Season " + strconv.Itoa(number) + "\n\nThis season is not in the history: it is still running, or no turn of it was resolved.\n"
	}
	w, err := engine.Load([]byte(r.final), rules)
	if err != nil {
		panic(err.Error())
	}
	var held []address
	for _, a := range strings.Split(r.owners, ",") {
		held = append(held, address(a))
	}
	var b strings.Builder
	b.WriteString("# Season " + strconv.Itoa(number) + "\n\n[Back to the map](" + webPath + ") · [All badges](" + webPath + ":badges)\n\n")
	b.WriteString(view.Plural(r.turns, "turn", "turns") + ", " + view.Plural(r.players, "person", "people") + " besides the house bots. " +
		"Final world hash `" + r.hash[:16] + "`; the next season's map was drawn from it.\n\n")
	b.WriteString("## The final map\n\n" + view.Map(w, nil, false) + "\n\n")
	b.WriteString("## Final standings\n\n| Rank | Player | Hexes | Score | Badge |\n|---:|---|---:|---:|---|\n")
	for i, p := range ranking(w) {
		name := "House bot " + strconv.Itoa(p)
		if held[p-1] != "" {
			name = "Player " + strconv.Itoa(p) + " `" + short(held[p-1]) + "`"
		}
		won := ""
		for _, bg := range badges {
			if bg.season == number && bg.owner == held[p-1] && bg.rank == i+1 {
				won = bg.title()
			}
		}
		pl := w.Player(p)
		b.WriteString("| " + strconv.Itoa(i+1) + " | " + view.Swatch(p) + " " + name + " | " + strconv.Itoa(pl.Tiles) + " | " +
			strconv.Itoa(pl.Score) + " | " + won + " |\n")
	}
	return b.String()
}

func badgesPage() string {
	var b strings.Builder
	b.WriteString("# Badges\n\n[Back to the map](" + webPath + ")\n\n")
	b.WriteString("At the end of each season the top " + strconv.Itoa(podium) + " places earn a badge, and the best-placed person " +
		"earns one even when house bots fill the podium. Badges are soulbound: the realm keeps them under the player's address " +
		"and has no function that moves them.\n\n")
	if len(badges) == 0 {
		b.WriteString("No season has ended yet.\n")
		return b.String()
	}
	b.WriteString("| Season | Badge | Address | Score |\n|---:|---|---|---:|\n")
	for i := len(badges) - 1; i >= 0; i-- {
		bg := badges[i]
		b.WriteString("| [" + strconv.Itoa(bg.season) + "](" + webPath + ":season/" + strconv.Itoa(bg.season) + ") | " + bg.title() +
			" | `" + bg.owner.String() + "` | " + strconv.Itoa(bg.score) + " |\n")
	}
	return b.String()
}

// Badges lists the badges of an address as JSON: [[season,rank,score]].
func Badges(addr string) string {
	var parts []string
	for _, bg := range badgesOf(address(addr)) {
		parts = append(parts, ints(bg.season, bg.rank, bg.score))
	}
	return "[" + strings.Join(parts, ",") + "]"
}

// History lists the finished seasons as JSON, newest first.
func History() string {
	var b strings.Builder
	b.WriteString("[")
	for i := len(past) - 1; i >= 0; i-- {
		r := past[i]
		if i < len(past)-1 {
			b.WriteString(",")
		}
		b.WriteString(`{"season":` + strconv.Itoa(r.number) + `,"turns":` + strconv.Itoa(r.turns) + `,"players":` + strconv.Itoa(r.players) +
			`,"winner":"` + r.winner.String() + `","leader":` + strconv.Quote(r.leader) + `,"score":` + strconv.Itoa(r.score) +
			`,"hash":"` + r.hash + `"}`)
	}
	b.WriteString("]")
	return b.String()
}
