// What one turn meant for one player, counted from the chain's events: the
// line shown after a turn and the totals on the result screen.

import { isFight, Kind, winner, type GameEvent } from "./events.ts";
import { total } from "./rules.ts";
import type { Board } from "./world.ts";

export interface TurnSummary {
  taken: number; // hexes captured
  lost: number; // hexes lost to others
  won: number; // fights won
  beaten: number; // fights lost (or ending with nobody standing)
  fallen: number; // own troops lost in fights
  recruited: number;
  built: number;
  rejected: number; // orders the engine refused
  gold: number; // change in gold over the turn
  score: number; // change in score over the turn
}

export const emptySummary = (): TurnSummary => ({ taken: 0, lost: 0, won: 0, beaten: 0, fallen: 0, recruited: 0, built: 0, rejected: 0, gold: 0, score: 0 });

export function summarize(events: GameEvent[], me: number, before?: Board, after?: Board): TurnSummary {
  const s = emptySummary();
  for (const ev of events) {
    switch (ev.kind) {
      case Kind.Captured:
        if (ev.player === me) s.taken++;
        else if (ev.prev === me) s.lost++;
        break;
      case Kind.Recruited:
        if (ev.player === me) s.recruited += total(ev.units);
        break;
      case Kind.Built:
        if (ev.player === me) s.built++;
        break;
      case Kind.Rejected:
        if (ev.player === me) s.rejected++;
        break;
    }
    if (isFight(ev) && ev.sides) {
      const k = ev.sides.findIndex((side) => side.player === me);
      if (k < 0) continue;
      const side = ev.sides[k];
      s.fallen += total(side.before) - total(side.after);
      if (winner(ev.sides) === k) s.won++;
      else s.beaten++;
    }
  }
  const a = before?.players[me - 1];
  const b = after?.players[me - 1];
  if (a && b) {
    s.gold = b.gold - a.gold;
    s.score = b.score - a.score;
  }
  return s;
}

export function addSummary(into: TurnSummary, s: TurnSummary): TurnSummary {
  for (const k of Object.keys(into) as (keyof TurnSummary)[]) into[k] += s[k];
  return into;
}
