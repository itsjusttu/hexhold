// Playing a turn back: the board animates step by step while the log fills
// in, with speed and skip controls.

import { isFight, steps, type GameEvent, type Names, type Step } from "../game/events.ts";
import { playerColor } from "../game/rules.ts";
import { story } from "../game/story.ts";
import type { Board } from "../game/world.ts";
import type { BoardHost } from "./board.ts";
import { dot, h, replace } from "./dom.ts";

export class TurnLog {
  readonly el = h("ol.log");
  private empty: string;
  me = 0; // the reader's seat: their lines stand out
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

  // add tells the events of one step.
  add(events: GameEvent[], names: Names): void {
    for (const line of story(events, names, this.me)) {
      const li = h(
        "li",
        {
          class: ["log-line", line.fight ? "fight" : "", line.mood].filter(Boolean).join(" "),
          onclick: () => this.onFocus(line.tile),
          title: line.detail ? `${line.detail}\nClick to show it on the map.` : "Show on the map",
        },
        h("span.log-icon", line.icon),
        line.player > 0 ? dot(playerColor(line.player)) : null,
        h("span", line.text),
      );
      this.el.append(li);
      li.scrollIntoView({ block: "nearest" });
    }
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
  speed = 2;
  // me is the reader's seat: steps without them play three times faster and
  // without a close-up, so their own turn arrives sooner.
  me = 0;
  // onFight shows a fight while the map plays it; the step waits for both.
  onFight: ((step: Step, speed: number) => Promise<void>) | null = null;
  onSkip: () => void = () => {};

  constructor(board: BoardHost, log: TurnLog) {
    this.board = board;
    this.log = log;
  }

  private skipped = false;

  async play(title: string, before: Board, events: GameEvent[], names: Names, after?: Board): Promise<void> {
    this.playing = true;
    this.skipped = false;
    this.log.start(title);
    this.board.view.instant = false;
    this.board.show(before);
    const list = steps(before, events);
    if (list.length === 0) this.log.note("A quiet turn: nobody did anything.");
    let close = false;
    for (const step of list) {
      this.log.add(step.events, names);
      // Read the view at every step: switching between 3D and flat replaces it.
      const view = this.board.view;
      const fight = step.events.some(isFight);
      const mine = this.me === 0 || step.events.some((e) => involves(e, this.me));
      view.speed = mine ? this.speed : this.speed * 3;
      if (fight && mine) view.closeUp(step.tile);
      else if (close) view.overview();
      else if (this.follow && step.tile >= 0) view.focus(step.tile);
      close = fight;
      // Others' arrivals and fights just appear; the log still tells them.
      const quick = !mine && step.phase !== "orders";
      if (quick) view.instant = true;
      await Promise.all([view.play(step), fight && this.onFight && !view.instant ? this.onFight(step, view.speed) : null]);
      if (quick && !this.skipped) view.instant = false;
      this.board.track(step.after);
    }
    this.board.view.overview();
    this.board.view.instant = false;
    this.board.view.speed = this.speed;
    this.board.show(after ?? (list.length ? list[list.length - 1].after : before));
    this.playing = false;
  }

  skip(): void {
    if (!this.playing) return;
    this.skipped = true;
    this.board.view.instant = true;
    this.onSkip();
  }

  // controls are the speed and skip buttons for a turn being played.
  controls(): HTMLElement {
    const speeds = [1, 2, 4];
    const buttons = speeds.map((s) =>
      h("button.chip", {
        onclick: () => {
          this.speed = this.board.view.speed = s;
          buttons.forEach((b, k) => b.classList.toggle("on", speeds[k] === s));
        },
      }, `${s}×`),
    );
    buttons[speeds.indexOf(this.speed)]?.classList.add("on");
    return h("div.speed", h("span.muted", "Speed"), ...buttons, h("button.chip", { onclick: () => this.skip() }, "Skip ⏭"));
  }
}

// involves reports whether an event is about player p: theirs, against
// them, or a fight they are in.
const involves = (e: GameEvent, p: number): boolean => e.player === p || e.prev === p || !!e.sides?.some((s) => s.player === p);
