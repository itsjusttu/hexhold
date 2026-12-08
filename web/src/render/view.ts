import type { Step } from "../game/events.ts";
import type { Board } from "../game/world.ts";

// A mark for an order the player has planned but not sent.
export interface PlanMark {
  kind: "R" | "B" | "M";
  tile: number;
  to?: number;
  text: string;
}

// BoardView draws a board and animates the steps of a turn. There are two:
// three.js, and a flat canvas for browsers without WebGL.
export interface BoardView {
  readonly kind: "3d" | "2d";
  // show draws a board at once, with no animation.
  show(board: Board): void;
  // play animates one step; the board ends as step.after.
  play(step: Step): Promise<void>;
  // instant makes running and coming animations finish at once.
  instant: boolean;
  speed: number;
  setPlan(marks: PlanMark[], player: number): void;
  select(tile: number, targets: number[]): void;
  setAutoRotate(on: boolean): void;
  // setInsets keeps the map clear of panels covering the left and right.
  setInsets(left: number, right: number): void;
  // focus aims the camera towards a hex; closeUp moves in on a fight there,
  // and overview pulls back to the whole map.
  focus(tile: number): void;
  closeUp(tile: number): void;
  overview(): void;
  onPick: (tile: number) => void;
  onHover: (tile: number, x: number, y: number) => void;
  dispose(): void;
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}
