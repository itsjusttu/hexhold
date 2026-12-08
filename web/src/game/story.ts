// story turns the events of one step into the few lines the turn log shows.
// Orders are summed up per player, except the reader's own, which are told in
// full; fights get one short line each, with the numbers in a tooltip.

import { describe, Kind, winner, type GameEvent, type Names, type Side } from "./events.ts";
import { buildings, total, unitsText, type Units } from "./rules.ts";

export type Mood = "" | "mine" | "won" | "lost";

export interface Line {
  icon: string;
  text: string;
  tile: number; // the hex to show when the line is clicked
  player: number; // whose colour the line wears, 0 for none
  fight: boolean;
  mood: Mood; // how the line concerns the reader
  detail?: string; // the full numbers, for a tooltip
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
// says puts a verb after a name: "Bot 2 holds", but "You hold".
const says = (who: string, you: string, other: string) => `${who} ${who === "You" ? you : other}`;
const add = (a: Units, b: Units): Units => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

function sideText(s: Side, name: Names): string {
  return `${name(s.player)} ${total(s.before)}→${total(s.after)}`;
}

// fightMood says how a fight went for the reader, if they were in it.
function fightMood(sides: Side[], me: number): Mood {
  const mine = sides.findIndex((s) => s.player === me);
  if (me === 0 || mine < 0) return "";
  return winner(sides) === mine ? "won" : "lost";
}

// orders sums up one player's orders of the turn in one line.
function orders(player: number, evs: GameEvent[], name: Names, me: number): Line[] {
  const out: Line[] = [];
  const parts: string[] = [];
  const recruits = evs.filter((e) => e.kind === Kind.Recruited);
  const builds = evs.filter((e) => e.kind === Kind.Built);
  const marches = evs.filter((e) => e.kind === Kind.Departed);
  const mine = player === me;

  if (recruits.length) {
    if (mine) parts.push(...recruits.map((e) => `recruited ${unitsText(e.units)} on hex ${e.tile}`));
    else parts.push(`recruited ${unitsText(recruits.reduce((u, e) => add(u, e.units), [0, 0, 0] as Units))}`);
  }
  for (const e of builds) parts.push(`built a ${buildings[e.building]?.name.toLowerCase() ?? "building"}${mine ? ` on hex ${e.tile}` : ""}`);
  if (marches.length) {
    if (mine) parts.push(...marches.map((e) => `sent ${unitsText(e.units)} to hex ${e.tile}`));
    else parts.push(`sent ${plural(marches.length, "army", "armies")} out`);
  }
  const first = recruits[0] ?? builds[0] ?? marches[0];
  if (first) {
    out.push({ icon: marches.length ? "→" : "+", text: `${name(player)} ${parts.join(", ")}`, tile: first.kind === Kind.Departed ? first.from : first.tile, player, fight: false, mood: mine ? "mine" : "" });
  }
  // Only the reader needs to know which of their orders were skipped.
  if (mine) {
    for (const e of evs.filter((e) => e.kind === Kind.Rejected)) {
      out.push({ icon: "✕", text: `Your order ${e.order + 1} was skipped: ${e.reason}`, tile: e.tile, player, fight: false, mood: "lost" });
    }
  }
  return out;
}

export function story(events: GameEvent[], name: Names, me = 0): Line[] {
  const out: Line[] = [];
  const byPlayer = new Map<number, GameEvent[]>();
  for (const ev of events) {
    switch (ev.kind) {
      case Kind.Forfeit:
      case Kind.ShieldEnded:
        out.push({ icon: "!", text: describe(ev, name), tile: ev.tile, player: ev.player, fight: false, mood: ev.player === me ? "lost" : "" });
        break;
      case Kind.Recruited:
      case Kind.Built:
      case Kind.Departed:
      case Kind.Rejected:
        if (!byPlayer.has(ev.player)) byPlayer.set(ev.player, []);
        byPlayer.get(ev.player)!.push(ev);
        break;
      case Kind.Clash: {
        const sides = ev.sides ?? [];
        const w = winner(sides);
        out.push({
          icon: "⚔",
          text: `On the road: ${sides.map((s) => sideText(s, name)).join(" vs ")}. ${says(w < 0 ? "Nobody" : name(sides[w].player), "march", "marches")} on.`,
          tile: ev.tile,
          player: 0,
          fight: true,
          mood: fightMood(sides, me),
          detail: describe(ev, name),
        });
        break;
      }
      case Kind.Battle: {
        const sides = ev.sides ?? [];
        const w = winner(sides);
        out.push({
          icon: "⚔",
          text: `Hex ${ev.tile}: ${sides.map((s) => sideText(s, name)).join(" vs ")}. ${w < 0 ? "Nobody survived." : `${says(name(sides[w].player), "hold", "holds")} it.`}`,
          tile: ev.tile,
          player: 0,
          fight: true,
          mood: fightMood(sides, me),
          detail: describe(ev, name),
        });
        break;
      }
      case Kind.Reinforced:
        // Walking into one's own hex is only news to its owner.
        if (ev.player === me) out.push({ icon: "↓", text: describe(ev, name), tile: ev.tile, player: ev.player, fight: false, mood: "mine" });
        break;
      case Kind.Captured:
        out.push({
          icon: "⚑",
          text: describe(ev, name),
          tile: ev.tile,
          player: ev.player,
          fight: false,
          mood: me === 0 ? "" : ev.player === me ? "won" : ev.prev === me ? "lost" : "",
        });
        break;
    }
  }
  // The reader's orders first, then everyone else's in seat order.
  const players = [...byPlayer.keys()].sort((a, b) => (a === me ? -1 : b === me ? 1 : a - b));
  const summed = players.flatMap((p) => orders(p, byPlayer.get(p)!, name, me));
  return [...summed, ...out];
}
