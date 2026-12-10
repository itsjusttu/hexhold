// Coach marks: a pulsing ring on the thing to tap and a short line beside it,
// one step at a time. A step ends when the player has done what it asks.

import { h, replace } from "./dom.ts";
import { sfx } from "./sfx.ts";

export interface CoachStep {
  text: string;
  // at is the point to ring, in page pixels, or an element; null centres the
  // line with no ring.
  at: () => [number, number] | HTMLElement | null;
  // done reports that the step is complete; a step without it waits for OK.
  done?: () => boolean;
}

export class Coach {
  readonly el = h("div.coach");
  private ring = h("div.coach-ring");
  private bubble = h("div.coach-bubble");
  private steps: CoachStep[];
  private k = 0;
  private frame = 0;
  private end: (finished: boolean) => void;

  constructor(steps: CoachStep[], end: (finished: boolean) => void) {
    this.steps = steps;
    this.end = end;
    this.el.append(this.ring, this.bubble);
    this.show();
    this.frame = requestAnimationFrame(this.tick);
  }

  get step(): number {
    return this.k;
  }

  private show(): void {
    const s = this.steps[this.k];
    const counted = this.steps.filter((x) => x.done).length;
    replace(
      this.bubble,
      h("p", s.text),
      h(
        "div.coach-foot",
        s.done ? h("span.coach-count", `${this.k + 1} / ${counted}`) : null,
        s.done
          ? h("button.link", { onclick: () => this.stop(false) }, "Skip tutorial")
          : h("button.btn-play.small", { onclick: () => this.next() }, "Got it"),
      ),
    );
    this.bubble.classList.remove("in");
    void this.bubble.offsetWidth;
    this.bubble.classList.add("in");
  }

  private next(): void {
    this.k++;
    if (this.k >= this.steps.length) {
      this.stop(true);
      return;
    }
    sfx("tap");
    this.show();
  }

  private tick = (): void => {
    this.frame = requestAnimationFrame(this.tick);
    const s = this.steps[this.k];
    if (!s) return;
    if (s.done?.()) {
      this.next();
      return;
    }
    this.place(s.at());
  };

  private place(at: [number, number] | HTMLElement | null): void {
    const box = this.el.getBoundingClientRect();
    let x = box.width / 2;
    let y = box.height / 2;
    let r = 0;
    if (at instanceof HTMLElement) {
      const b = at.getBoundingClientRect();
      x = b.left + b.width / 2 - box.left;
      y = b.top + b.height / 2 - box.top;
      r = Math.max(b.width, b.height) / 2 + 10;
    } else if (at) {
      x = at[0] - box.left;
      y = at[1] - box.top;
      r = 38;
    }
    this.ring.hidden = r === 0;
    this.ring.style.cssText = `left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px`;
    // The line goes above a ring in the lower half, below one in the upper.
    const bw = this.bubble.offsetWidth;
    const bh = this.bubble.offsetHeight;
    const left = Math.max(10, Math.min(box.width - bw - 10, x - bw / 2));
    // Beside a button, the line sits next to it. On the map it keeps to the
    // far edge of the screen, clear of the ringed hex and its neighbours.
    const onMap = !(at instanceof HTMLElement);
    const top =
      r === 0 ? y - bh / 2 : onMap ? (y > box.height * 0.5 ? 70 : box.height - bh - 180) : y > box.height * 0.5 ? y - r - bh - 14 : y + r + 14;
    this.bubble.style.left = `${left}px`;
    this.bubble.style.top = `${Math.max(64, Math.min(box.height - bh - 10, top))}px`;
  }

  stop(finished: boolean): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.el.remove();
    this.end(finished);
  }
}
