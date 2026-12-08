// Hex geometry, the same as the engine's (gno/p/engine/hex.gno): axial
// coordinates (q, r), the centre at (0, 0), hexes numbered row by row from
// r = -radius, q ascending inside a row.

export const tileCount = (radius: number): number => 3 * radius * (radius + 1) + 1;

export function distance(q1: number, r1: number, q2: number, r2: number): number {
  const dq = q1 - q2;
  const dr = r1 - r2;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

const firstQ = (radius: number, r: number): number => (r < 0 ? -radius - r : -radius);

// The directions of Neighbor, in the engine's order.
const dirs: [number, number][] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

// Grid answers coordinate questions for one map size; it is built once.
export class Grid {
  readonly radius: number;
  readonly count: number;
  private readonly qs: Int16Array;
  private readonly rs: Int16Array;
  private readonly rows: number[] = [];

  constructor(radius: number) {
    this.radius = radius;
    this.count = tileCount(radius);
    this.qs = new Int16Array(this.count);
    this.rs = new Int16Array(this.count);
    let i = 0;
    for (let r = -radius; r <= radius; r++) {
      this.rows.push(i);
      const first = firstQ(radius, r);
      for (let q = first; q <= first + 2 * radius - Math.abs(r); q++) {
        this.qs[i] = q;
        this.rs[i] = r;
        i++;
      }
    }
  }

  coord(i: number): [number, number] {
    return [this.qs[i], this.rs[i]];
  }

  index(q: number, r: number): number {
    if (distance(q, r, 0, 0) > this.radius) return -1;
    return this.rows[r + this.radius] + q - firstQ(this.radius, r);
  }

  neighbor(i: number, d: number): number {
    const [dq, dr] = dirs[d];
    return this.index(this.qs[i] + dq, this.rs[i] + dr);
  }

  neighbors(i: number): number[] {
    const out: number[] = [];
    for (let d = 0; d < 6; d++) {
      const n = this.neighbor(i, d);
      if (n >= 0) out.push(n);
    }
    return out;
  }

  adjacent(a: number, b: number): boolean {
    return distance(this.qs[a], this.rs[a], this.qs[b], this.rs[b]) === 1;
  }

  // position is the centre of hex i on a plane, for pointy-top hexes whose
  // corners are 1 from the centre: x to the right, y down the screen.
  position(i: number): [number, number] {
    const q = this.qs[i];
    const r = this.rs[i];
    return [Math.sqrt(3) * (q + r / 2), 1.5 * r];
  }
}

const grids = new Map<number, Grid>();

export function grid(radius: number): Grid {
  let g = grids.get(radius);
  if (!g) {
    g = new Grid(radius);
    grids.set(radius, g);
  }
  return g;
}
