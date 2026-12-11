// Onyx serves reads from several nodes behind one address, and a node that
// lags answers with an older world. lag spots such an answer, so the client
// can ask again instead of showing the map going back in time.

export interface Mark {
  season: number;
  open: number; // the epoch open for orders, which follows the clock
  resolved: number;
  start?: number; // unix seconds
  epochSeconds?: number;
  starting?: boolean;
}

// lag says why a status looks older than one already seen or than the clock,
// or "" when it looks current. A one-epoch gap is allowed for block times.
export function lag(s: Mark, seen: Mark | null, now: number): string {
  if (seen && (s.season < seen.season || (s.season === seen.season && (s.open < seen.open || s.resolved < seen.resolved)))) {
    return `season ${s.season} epoch ${s.open}, older than season ${seen.season} epoch ${seen.open} seen before`;
  }
  if (!s.starting && s.start !== undefined && s.epochSeconds) {
    const expected = Math.floor((now - s.start) / s.epochSeconds) + 1;
    if (s.open < expected - 1) return `epoch ${s.open}, but the clock says ${expected}`;
  }
  return "";
}
