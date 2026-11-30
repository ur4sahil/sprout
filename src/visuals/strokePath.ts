// Reading the hand-writing strokes in src/content/data/letterStrokes.ts: where a stroke starts, which way the
// pencil first moves, and points along it (for the tests that keep every stroke inside its box).
// A stroke uses only absolute M, L and C, and starts with M.

export type Point = [number, number];
export interface Segment {
  from: Point;
  kind: 'L' | 'C';
  points: Point[]; // L: [to]. C: [control, control, to]
}

const ARITY: Record<string, number> = { M: 2, L: 2, C: 6 };

// The stroke as straight lines and curves, or null when it is not a stroke this app can draw.
export function parseStroke(d: string): Segment[] | null {
  const tokens = d.trim().split(/[\s,]+/);
  if (tokens[0] !== 'M') return null;
  const segments: Segment[] = [];
  let at: Point | null = null;
  let i = 0;
  while (i < tokens.length) {
    const command = tokens[i] ?? '';
    const arity = ARITY[command];
    if (arity === undefined) return null;
    const values = tokens.slice(i + 1, i + 1 + arity).map(Number);
    if (values.length !== arity || values.some((value) => !Number.isFinite(value))) return null;
    const points: Point[] = [];
    for (let p = 0; p < values.length; p += 2) points.push([values[p] ?? 0, values[p + 1] ?? 0]);
    if (command === 'M') {
      if (at !== null) return null; // one stroke is one pencil line
      at = points[0] ?? null;
    } else if (at !== null) {
      segments.push({ from: at, kind: command === 'L' ? 'L' : 'C', points });
      at = points[points.length - 1] ?? at;
    }
    i += 1 + arity;
  }
  return at === null || segments.length === 0 ? null : segments;
}

function pointOn(segment: Segment, t: number): Point {
  const [x0, y0] = segment.from;
  if (segment.kind === 'L') {
    const [x1, y1] = segment.points[0] ?? segment.from;
    return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  }
  const [[x1, y1], [x2, y2], [x3, y3]] = segment.points as [Point, Point, Point];
  const u = 1 - t;
  return [u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3];
}

// Points along the whole stroke, `steps` on each piece.
export function pointsAlong(d: string, steps = 24): Point[] {
  const segments = parseStroke(d) ?? [];
  const first = startOf(d);
  const out: Point[] = [[first.x, first.y]];
  for (const segment of segments) for (let s = 1; s <= steps; s += 1) out.push(pointOn(segment, s / steps));
  return out;
}

// Where the pencil goes down, and the way it first moves (a unit vector; straight down for a dot).
export function startOf(d: string): { x: number; y: number; dx: number; dy: number } {
  const tokens = d.trim().split(/[\s,]+/);
  const x = Number(tokens[1] ?? 0);
  const y = Number(tokens[2] ?? 0);
  for (const segment of parseStroke(d) ?? []) {
    for (const [px, py] of segment.points) {
      const length = Math.hypot(px - x, py - y);
      if (length > 0.5) return { x, y, dx: (px - x) / length, dy: (py - y) / length };
    }
  }
  return { x, y, dx: 0, dy: 1 };
}

// A stroke so short it is drawn as a dot (the dot over i and j).
export function isDot(d: string): boolean {
  const points = pointsAlong(d, 2);
  const [x, y] = points[0] ?? [0, 0];
  return points.every(([px, py]) => Math.hypot(px - x, py - y) < 4);
}

// A small arrow beside a stroke's start, pointing the way the pencil first goes: `side` to its left-hand side,
// `length` long. On-screen tracing draws it; a printed model draws its own.
export function startArrow(d: string, side = 14, length = 22, head = 6): string {
  const { x, y, dx, dy } = startOf(d);
  const ax = x - dy * side;
  const ay = y + dx * side;
  const bx = ax + dx * length;
  const by = ay + dy * length;
  return `M ${ax} ${ay} L ${bx} ${by} M ${bx - dx * head - dy * head} ${by - dy * head + dx * head} L ${bx} ${by} L ${bx - dx * head + dy * head} ${by - dy * head - dx * head}`;
}
