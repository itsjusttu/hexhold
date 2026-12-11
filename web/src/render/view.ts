import type { Step } from "../game/events.ts";
import type { Season } from "../game/seasons.ts";
import type { Board } from "../game/world.ts";

// A mark for an order the player has planned but not sent.
export interface PlanMark {
  kind: "R" | "B" | "M";
  tile: number;
  to?: number;
  text: string;
}

// A hex the selected troops can march to. A foe's hex carries the battle
// forecast as text.
export interface Target {
  tile: number;
  foe?: boolean;
  text?: string;
}

// Insets are the parts of the board covered by panels and bars, in pixels.
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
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
  select(tile: number, targets: Target[]): void;
  setAutoRotate(on: boolean): void;
  // setSeason dresses the map for a time of year; it is only a picture.
  setSeason(season: Season): void;
  // setInsets keeps the map clear of panels covering its edges.
  setInsets(insets: Insets): void;
  // focus aims the camera towards a hex; closeUp moves in on a fight there,
  // and overview pulls back to the whole map.
  focus(tile: number): void;
  closeUp(tile: number): void;
  overview(): void;
  // anchor keeps hex i in view when the map is wider than the screen: the
  // player's keep, so they start where their troops are.
  anchor(i: number): void;
  // markHome marks the person's own keep (-1: none); flyTo brings the camera
  // to a hex and leaves it there; repaint redraws after the seat colours change.
  markHome(tile: number, text?: string): void;
  flyTo(tile: number): void;
  repaint(): void;
  // snapshot draws the map now and returns a copy of the picture.
  snapshot(): HTMLCanvasElement;
  // screenOf is where hex i is drawn, in pixels from the board's top left.
  screenOf(i: number): [number, number] | null;
  onPick: (tile: number) => void;
  onHover: (tile: number, x: number, y: number) => void;
  // onUnplan asks to remove the planned order with index k, tapped on the map.
  onUnplan: (k: number) => void;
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
