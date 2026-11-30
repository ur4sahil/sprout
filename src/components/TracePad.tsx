import type { PointerEvent } from 'react';
import { useRef, useState } from 'react';
import { HINDI_BASE, HINDI_GLYPH_HEIGHT, HINDI_HEADLINE } from '../content/data/hindi/strokes';
import type { Glyph } from '../content/data/letterStrokes';
import { BASE_LINE, GLYPH_HEIGHT, MIDDLE_LINE, TOP_LINE } from '../content/data/letterStrokes';
import type { Point } from '../visuals/strokePath';
import { isDot, startArrow, startOf } from '../visuals/strokePath';
import type { TraceRules } from '../visuals/traceCheck';
import { checkTrace, startsNear, TRACE_RULES } from '../visuals/traceCheck';
import styles from './TracePad.module.css';

interface Props {
  // The letter, sign or digit to trace: its strokes in writing order (a vowel sign also has a dotted guide).
  glyph: Glyph & { guide?: readonly string[] };
  // What a screen reader says, for example "Trace क".
  label: string;
  // Called once, when the last stroke has been traced.
  onDone: () => void;
  // Called each time a stroke is accepted, with its place (0 for the first) and how many there are.
  onStroke?: (index: number, total: number) => void;
  // Which writing lines to draw and how tall the box is: Devanagari (headline and base line) or Latin.
  script?: 'hindi' | 'latin';
  // How forgiving the tracing is. The default suits a small child's finger.
  rules?: TraceRules;
}

const BOXES = {
  hindi: { height: HINDI_GLYPH_HEIGHT, solid: [HINDI_HEADLINE], soft: [HINDI_BASE] },
  latin: { height: GLYPH_HEIGHT, solid: [TOP_LINE, BASE_LINE], soft: [MIDDLE_LINE] },
};
// Room round the glyph, in its own units, for the start dot, the arrow and a finger that strays.
const ROOM = 26;
const START_DOT = 9;
const DOT = 6;

// One letter to trace with a finger (plan section 22, tracing). Its strokes are shown dashed; the stroke to
// write now has a start dot and an arrow. The child traces each stroke in order: a line that starts at the dot,
// stays on the stroke and follows it to its end is accepted and the stroke turns solid (the rules are in
// src/visuals/traceCheck.ts). A finger that goes down anywhere else draws nothing, and a line that wanders off
// just goes away: there is never a cross or a sound for a miss. After the last stroke it calls `onDone`.
// Give it a `key` that changes with the glyph, so a new letter starts fresh. The page never scrolls or zooms
// under the finger.
export default function TracePad({ glyph, label, onDone, onStroke, script = 'hindi', rules = TRACE_RULES }: Props) {
  const [done, setDone] = useState(0);
  const [line, setLine] = useState<Point[] | null>(null);
  const [gone, setGone] = useState<{ points: Point[]; turn: number } | null>(null);
  const drawing = useRef<Point[] | null>(null);
  const doneRef = useRef(0);
  const turns = useRef(0);
  const box = BOXES[script];
  const width = glyph.width + ROOM * 2;
  const height = box.height + ROOM * 2;
  const total = glyph.strokes.length;
  const current = done < total ? glyph.strokes[done] : undefined;

  // Where the finger is, in the glyph's own units (the drawing is fitted inside the element and centred).
  const place = (event: PointerEvent<SVGSVGElement>): Point => {
    const frame = event.currentTarget.getBoundingClientRect();
    if (frame.width === 0 || frame.height === 0) return [event.clientX - ROOM, event.clientY - ROOM];
    const scale = Math.min(frame.width / width, frame.height / height);
    const left = frame.left + (frame.width - width * scale) / 2;
    const top = frame.top + (frame.height - height * scale) / 2;
    return [(event.clientX - left) / scale - ROOM, (event.clientY - top) / scale - ROOM];
  };

  function accept(): void {
    const index = doneRef.current;
    doneRef.current = index + 1;
    drawing.current = null;
    setLine(null);
    setDone(index + 1);
    onStroke?.(index, total);
    if (index + 1 === total) onDone();
  }

  function start(event: PointerEvent<SVGSVGElement>): void {
    const stroke = glyph.strokes[doneRef.current];
    if (stroke === undefined) return;
    const point = place(event);
    // A finger that goes down away from the start dot draws nothing.
    if (!startsNear(point, stroke, rules)) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drawing.current = [point];
    setGone(null);
    setLine([point]);
  }

  function move(event: PointerEvent<SVGSVGElement>): void {
    const stroke = glyph.strokes[doneRef.current];
    if (!drawing.current || stroke === undefined) return;
    const points = [...drawing.current, place(event)];
    drawing.current = points;
    // The stroke is done the moment it has been followed to its end: the finger need not lift exactly there.
    if (!isDot(stroke) && checkTrace(points, stroke, rules).ok) accept();
    else setLine(points);
  }

  function end(): void {
    const stroke = glyph.strokes[doneRef.current];
    const points = drawing.current;
    if (!points || stroke === undefined) return;
    if (checkTrace(points, stroke, rules).ok) {
      accept();
      return;
    }
    // Not this time: the line fades away and the stroke waits, with nothing said.
    drawing.current = null;
    turns.current += 1;
    setLine(null);
    setGone({ points, turn: turns.current });
  }

  const arrow = current !== undefined && !isDot(current) ? startArrow(current) : null;
  const at = current !== undefined ? startOf(current) : null;
  return (
    <svg
      className={styles.pad}
      viewBox={`${-ROOM} ${-ROOM} ${width} ${height}`}
      role="img"
      aria-label={label}
      data-trace-pad=""
      data-strokes={total}
      data-done={done}
      data-finished={done === total ? '' : undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <path d={box.solid.map((y) => `M ${-ROOM} ${y} H ${glyph.width + ROOM}`).join(' ')} className={styles.line} />
      <path d={box.soft.map((y) => `M ${-ROOM} ${y} H ${glyph.width + ROOM}`).join(' ')} className={styles.lineSoft} />
      {(glyph.guide ?? []).map((d, i) => (
        <path key={`guide-${i}`} d={d} className={styles.guide} data-guide="" />
      ))}
      {glyph.strokes.map((stroke, i) => {
        const state = i < done ? 'done' : i === done ? 'now' : 'later';
        const look = state === 'done' ? styles.done : state === 'now' ? styles.now : styles.later;
        if (isDot(stroke)) {
          const dot = startOf(stroke);
          return <circle key={i} cx={dot.x} cy={dot.y + 1} r={DOT} className={`${styles.dot} ${look}`} data-stroke={i + 1} data-state={state} />;
        }
        // A finished stroke is drawn in along its length (pathLength makes that the same for every stroke).
        return <path key={`${i}-${state}`} d={stroke} pathLength={state === 'done' ? 1 : undefined} className={`${styles.stroke} ${look}`} data-stroke={i + 1} data-state={state} />;
      })}
      {gone && <polyline key={gone.turn} points={gone.points.map(([x, y]) => `${x},${y}`).join(' ')} className={`${styles.finger} ${styles.gone}`} data-finger-gone="" />}
      {line && line.length > 1 && <polyline points={line.map(([x, y]) => `${x},${y}`).join(' ')} className={styles.finger} data-finger="" />}
      {arrow && <path d={arrow} className={styles.arrow} data-arrow={done + 1} />}
      {at && <circle cx={at.x} cy={at.y} r={START_DOT} className={styles.start} data-start-dot={done + 1} />}
    </svg>
  );
}
