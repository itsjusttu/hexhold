// Playing a turn back: the board animates step by step while the log fills
// in, with speed and skip controls.

import { describe, isFight, Kind, steps, type GameEvent, type Names } from "../game/events.ts";
import { playerColor } from "../game/rules.ts";
import type { Board } from "../game/world.ts";
import type { BoardHost } from "./board.ts";
import { dot, h, replace } from "./dom.ts";

const icons: Record<number, string> = {
  [Kind.Forfeit]: "!",
  [Kind.ShieldEnded]: "◇",
  [Kind.Rejected]: "✕",
  [Kind.Recruited]: "+",
  [Kind.Built]: "⌂",
  [Kind.Departed]: "→",
  [Kind.Clash]: "⚔",
  [Kind.Reinforced]: "↓",
  [Kind.Battle]: "⚔",
  [Kind.Captured]: "⚑",
};

export class TurnLog {
  readonly el = h("ol.log");
  private empty: string;
  onFocus: (tile: number) => void = () => {};

  constructor(empty: string) {
    this.empty = empty;
    this.clear();
  }

  clear(note = this.empty): void {
    replace(this.el, h("li.log-empty", note));
  }

  start(title: string): void {
    replace(this.el, h("li.log-title", title));
  }

  add(ev: GameEvent, names: Names): void {
    const tile = ev.tile;
    const who = ev.kind === Kind.Clash || ev.kind === Kind.Battle ? 0 : ev.player;
    const li = h(
      "li",
      { class: `log-line kind-${ev.kind}${isFight(ev) ? " fight" : ""}`, onclick: () => this.onFocus(tile), title: "Show on the map" },
      h("span.log-icon", icons[ev.kind] ?? "·"),
      who > 0 ? dot(playerColor(who)) : null,
      h("span", describe(ev, names)),
    );
    this.el.append(li);
    li.scrollIntoView({ block: "nearest" });
  }

  note(text: string): void {
    this.el.append(h("li.log-note", text));
  }
}

// TurnPlayer animates one turn on a board and writes its log.
export class TurnPlayer {
  private board: BoardHost;
  private log: TurnLog;
  follow = false; // glide the camera to each step, for big maps
  playing = false;

  constructor(board: BoardHost, log: TurnLog) {
    this.board = board;
    this.log = log;
  }

  async play(title: string, before: Board, events: GameEvent[], names: Names, after?: Board): Promise<void> {
    const view = this.board.view;
    this.playing = true;
    this.log.start(title);
    view.instant = false;
    this.board.show(before);
    const list = steps(before, events);
    if (list.length === 0) this.log.note("A quiet turn: nobody did anything.");
    for (const step of list) {
      for (const ev of step.events) this.log.add(ev, names);
      if (this.follow && step.tile >= 0) view.focus(step.tile);
      await view.play(step);
      this.board.track(step.after);
    }
    view.instant = false;
    this.board.show(after ?? (list.length ? list[list.length - 1].after : before));
    this.playing = false;
  }

  skip(): void {
    if (this.playing) this.board.view.instant = true;
  }

  // controls are the speed and skip buttons for a turn being played.
  controls(): HTMLElement {
    const speeds = [1, 2, 4];
    const buttons = speeds.map((s) =>
      h("button.chip", {
        onclick: () => {
          this.board.view.speed = s;
          buttons.forEach((b, k) => b.classList.toggle("on", speeds[k] === s));
        },
      }, `${s}×`),
    );
    buttons[speeds.indexOf(this.board.view.speed)]?.classList.add("on");
    return h("div.speed", h("span.muted", "Speed"), ...buttons, h("button.chip", { onclick: () => this.skip() }, "Skip ⏭"));
  }
}
