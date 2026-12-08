// A small tween clock. Views call update() once per frame; animations are
// promises, so a step reads as a sequence of awaits.

export type Ease = (t: number) => number;

export const ease = {
  linear: (t: number) => t,
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  back: (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
};

interface Tween {
  elapsed: number;
  duration: number;
  update: (t: number) => void;
  ease: Ease;
  done: () => void;
}

export class Animator {
  speed = 1;
  private tweens: Tween[] = [];
  private _instant = false;

  get instant(): boolean {
    return this._instant;
  }

  // Setting instant finishes every running tween and makes new ones finish
  // as soon as they start.
  set instant(on: boolean) {
    this._instant = on;
    if (on) this.finishAll();
  }

  tween(ms: number, update: (t: number) => void, easing: Ease = ease.inOut): Promise<void> {
    return new Promise((done) => {
      if (this._instant || ms <= 0) {
        update(1);
        done();
        return;
      }
      update(0);
      this.tweens.push({ elapsed: 0, duration: ms, update, ease: easing, done });
    });
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  update(dt: number): void {
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      tw.elapsed += dt * this.speed;
      const t = Math.min(1, tw.elapsed / tw.duration);
      tw.update(tw.ease(t));
      if (t < 1) this.tweens.push(tw);
      else tw.done();
    }
  }

  finishAll(): void {
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      tw.update(1);
      tw.done();
    }
  }
}
