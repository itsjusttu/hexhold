// Plays a recorded quick battle (see chain/snapshot.ts) on a board, turn by
// turn, while the page waits for the chain.

import type { BattleSnap } from "../chain/snapshot.ts";
import type { Names } from "../game/events.ts";
import { decodeHex } from "../game/world.ts";
import type { TurnPlayer } from "./turn.ts";
import type { BoardHost } from "./board.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// playRecorded plays the battle once, from the first turn to the last, and
// stops early (at a turn's end) when stop() says so. The caller loops it.
export async function playRecorded(
  host: BoardHost,
  player: TurnPlayer,
  battle: BattleSnap,
  names: Names,
  stop: () => boolean,
  onTurn: (turn: number, of: number) => void = () => {},
): Promise<void> {
  let before = battle.start;
  host.show(decodeHex(before));
  await rest(1500, stop);
  for (let k = 0; k < battle.turns.length && !stop(); k++) {
    const turn = battle.turns[k];
    onTurn(k + 1, battle.turns.length);
    await player.play(`Turn ${k + 1}`, decodeHex(before), turn.events, names, decodeHex(turn.after));
    before = turn.after;
    await rest(900, stop);
  }
  await rest(2500, stop);
}

// rest waits, but gives up as soon as stop() is true.
async function rest(ms: number, stop: () => boolean): Promise<void> {
  for (let t = 0; t < ms && !stop(); t += 100) await sleep(100);
}
