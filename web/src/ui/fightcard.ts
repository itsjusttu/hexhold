// A fight card: the two sides of a battle the player took part in, their
// dice and the outcome, shown while the map plays the fight. The dice are the
// engine's luck rolls (90-110%), drawn as a die face from 1 to 6.

import { Kind, winner, type GameEvent, type Names } from "../game/events.ts";
import { emblem, guards, type Faction } from "../game/factions.ts";
import { terrainDefense } from "../game/forecast.ts";
import { buildings, classes } from "../game/rules.ts";
import type { Board } from "../game/world.ts";
import { h } from "./dom.ts";
import { icon, unitIcons } from "./icons.ts";

const pips: Record<number, [number, number][]> = {
  1: [[12, 12]],
  2: [[7, 7], [17, 17]],
  3: [[7, 7], [12, 12], [17, 17]],
  4: [[7, 7], [17, 7], [7, 17], [17, 17]],
  5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]],
  6: [[7, 6], [17, 6], [7, 12], [17, 12], [7, 18], [17, 18]],
};

// face turns a luck roll into a die face: 90-93 is a 1, 108-110 a 6.
export const face = (luck: number): number => Math.max(1, Math.min(6, 1 + Math.floor((luck - 90) / 3.5)));

function drawDie(el: HTMLElement, n: number): void {
  el.innerHTML =
    `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#fbf3df" stroke="#2a1c10" stroke-width="1.4"/>` +
    pips[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.1" fill="#2a1c10"/>`).join("") +
    `</svg>`;
}

// die rolls for a moment, then lands on the face for luck.
function die(luck: number, ms: number): HTMLElement {
  const el = h("span.die", { title: `Luck ${luck}%` });
  drawDie(el, 1 + Math.floor(Math.random() * 6));
  el.classList.add("rolling");
  const spin = setInterval(() => drawDie(el, 1 + Math.floor(Math.random() * 6)), 70);
  setTimeout(() => {
    clearInterval(spin);
    el.classList.remove("rolling");
    drawDie(el, face(luck));
  }, ms);
  return el;
}

export interface FightContext {
  me: number;
  names: Names;
  faction: (p: number) => Faction | undefined;
  board: Board; // the board before the fight
  speed: number;
}

// fightCard builds the card for a battle or a clash and how long to show it.
export function fightCard(ev: GameEvent, ctx: FightContext): { el: HTMLElement; ms: number } {
  const sides = ev.sides ?? [];
  const w = winner(sides);
  const roll = 650 / ctx.speed;
  const tile = ctx.board.tiles[ev.tile];
  const bonus = ev.kind === Kind.Battle && tile ? terrainDefense(tile.terrain) + (buildings[tile.building]?.defense ?? 0) : 0;
  const mine = sides.findIndex((s) => s.player === ctx.me);

  const column = (k: number) => {
    const s = sides[k];
    const f = s.player === 0 ? guards : ctx.faction(s.player);
    return h(
      "div.fight-side",
      { class: [k === w ? "won" : "lost", s.player === ctx.me ? "me" : ""].filter(Boolean).join(" ") },
      h("div.fight-who", f ? emblem(f, 34) : null, h("b", s.player === ctx.me ? "You" : ctx.names(s.player))),
      h(
        "div.fight-units",
        ...classes.map((c, n) =>
          s.before[n] > 0
            ? h(
                "span.fight-unit",
                { title: `${c.name}: ${s.before[n]} → ${s.after[n]}` },
                icon(unitIcons[n]),
                h("b", String(s.after[n])),
                s.after[n] < s.before[n] ? h("small.loss", `−${s.before[n] - s.after[n]}`) : null,
              )
            : null,
        ),
      ),
      h(
        "div.fight-roll",
        die(s.luck, roll),
        h("span.fight-power", { title: "Strength after luck and defence" }, icon("swords"), String(Math.round(s.power / 100))),
        s.defending && bonus ? h("span.fight-bonus", { title: "Defence bonus from terrain and buildings" }, `+${bonus}%`) : null,
      ),
    );
  };

  let verdict: string;
  if (w < 0) verdict = "Both sides wiped out";
  else if (mine < 0) verdict = `${ctx.names(sides[w].player)} wins`;
  else if (w === mine) verdict = ev.kind === Kind.Clash ? "You win the clash on the road" : sides[mine].defending ? "You hold the hex!" : "You take the hex!";
  else verdict = ev.kind === Kind.Clash ? "Your army is stopped on the road" : sides[mine].defending ? "Your hex falls" : "Your attack fails";

  const good = mine >= 0 && w === mine;
  // The attacker on the left, the defender on the right.
  const attacker = sides[0]?.defending ? 1 : 0;
  const el = h(
    "div.fight-card",
    h("div.fight-title", icon("swords"), ev.kind === Kind.Clash ? "Clash on the road" : `Battle for hex ${ev.tile}`),
    h("div.fight-sides", column(attacker), h("span.fight-vs", "vs"), column(1 - attacker)),
    h("div.fight-verdict", { class: mine < 0 ? "" : good ? "good" : "bad" }, verdict),
  );
  // Sides beyond two are rare (three armies at one hex); the card shows the
  // first two and the log tells the rest.
  return { el, ms: roll + 1500 / ctx.speed };
}
