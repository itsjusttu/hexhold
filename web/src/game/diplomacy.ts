// One player's view of the world's treaties, from the realm's Status.

import type { WorldStatus } from "../chain/realms.ts";

export interface Pact {
  other: number;
  from: number; // the first turn it binds
  until: number; // the last turn it binds, 0 while no one has given notice
}

export interface Relations {
  pacts: Pact[];
  incoming: number[]; // players who offer me a treaty
  outgoing: number[]; // players I have offered one
  open: number[]; // players I could offer one
}

export function relations(s: WorldStatus, me: number): Relations {
  const pacts: Pact[] = [];
  for (const [a, b, from, until] of s.treaties ?? []) {
    if (a === me || b === me) pacts.push({ other: a === me ? b : a, from, until });
  }
  const incoming = (s.offers ?? []).filter(([, to]) => to === me).map(([from]) => from);
  const outgoing = (s.offers ?? []).filter(([from]) => from === me).map(([, to]) => to);
  const taken = new Set([me, ...pacts.map((p) => p.other), ...incoming, ...outgoing]);
  const open = s.players.map((p) => p.player).filter((p) => !taken.has(p));
  return { pacts, incoming, outgoing, open };
}

// partner reports whether a treaty between me and other forbids marching in
// the given turn.
export function partner(s: WorldStatus, me: number, other: number, turn: number): boolean {
  return relations(s, me).pacts.some((p) => p.other === other && turn >= p.from && (p.until === 0 || turn <= p.until));
}
