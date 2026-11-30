import { cleanup, fireEvent, render } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TracePad from '../../src/components/TracePad';
import { HINDI_STROKES } from '../../src/content/data/hindi/strokes';
import type { Glyph } from '../../src/content/data/letterStrokes';
import { LETTER_STROKES } from '../../src/content/data/letterStrokes';
import type { Point } from '../../src/visuals/strokePath';
import { isDot, startOf } from '../../src/visuals/strokePath';
import { strokeSamples } from '../../src/visuals/traceCheck';

// The pad leaves this much room round the glyph; in a test the element has no size, so a pointer's place is
// the glyph's own units plus this.
const ROOM = 26;
const glyphOf = (key: string): Glyph & { guide?: readonly string[] } => HINDI_STROKES[key] ?? { width: 0, strokes: [] };

function drag(pad: Element, points: readonly Point[], lift = true): void {
  const [first, ...rest] = points;
  if (!first) return;
  fireEvent.pointerDown(pad, { pointerId: 1, clientX: first[0] + ROOM, clientY: first[1] + ROOM });
  for (const [x, y] of rest) fireEvent.pointerMove(pad, { pointerId: 1, clientX: x + ROOM, clientY: y + ROOM });
  if (lift) fireEvent.pointerUp(pad, { pointerId: 1 });
}

// A finger following one stroke from its start dot to its end.
function trace(pad: Element, stroke: string): void {
  if (isDot(stroke)) {
    const { x, y } = startOf(stroke);
    drag(pad, [[x, y]]);
    return;
  }
  drag(pad, strokeSamples(stroke).filter((_, i, all) => i % 4 === 0 || i === all.length - 1));
}

function show(key: string, script: 'hindi' | 'latin' = 'hindi') {
  const onDone = vi.fn();
  const onStroke = vi.fn();
  const glyph = script === 'hindi' ? glyphOf(key) : (LETTER_STROKES[key] ?? { width: 0, strokes: [] });
  const view = render(<TracePad glyph={glyph} label={`Trace ${key}`} onDone={onDone} onStroke={onStroke} script={script} />);
  const pad = view.container.querySelector('[data-trace-pad]');
  if (!pad) throw new Error('no pad');
  return { pad, onDone, onStroke, glyph };
}

const states = (pad: Element): (string | null)[] => [...pad.querySelectorAll('[data-stroke]')].map((each) => each.getAttribute('data-state'));

afterEach(cleanup);

// Tracing a letter with a finger (plan section 22).
describe('the trace pad', () => {
  it('shows every stroke dashed, with a start dot and an arrow on the first one only', () => {
    const { pad, glyph } = show('क');
    expect(pad.getAttribute('aria-label')).toBe('Trace क');
    expect(pad.getAttribute('data-strokes')).toBe(String(glyph.strokes.length));
    expect(states(pad)).toEqual(['now', 'later', 'later', 'later']);
    expect([...pad.querySelectorAll('[data-start-dot]')].map((dot) => dot.getAttribute('data-start-dot'))).toEqual(['1']);
    expect([...pad.querySelectorAll('[data-arrow]')].map((arrow) => arrow.getAttribute('data-arrow'))).toEqual(['1']);
    const start = startOf(glyph.strokes[0] ?? '');
    expect(Number(pad.querySelector('[data-start-dot]')?.getAttribute('cx'))).toBe(start.x);
    expect(pad.querySelector('text')).toBeNull(); // no words, no font
  });

  it('each stroke traced in order turns solid, the dot and arrow move on, and the last one calls onDone once', () => {
    const { pad, onDone, onStroke, glyph } = show('क');
    glyph.strokes.forEach((stroke, i) => {
      expect(onDone).not.toHaveBeenCalled();
      expect(pad.querySelector('[data-start-dot]')?.getAttribute('data-start-dot')).toBe(String(i + 1));
      trace(pad, stroke);
      expect(pad.getAttribute('data-done')).toBe(String(i + 1));
      expect(onStroke).toHaveBeenLastCalledWith(i, glyph.strokes.length);
    });
    expect(states(pad)).toEqual(['done', 'done', 'done', 'done']);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(pad.getAttribute('data-finished')).toBe('');
    expect(pad.querySelector('[data-start-dot]')).toBeNull();
    expect(pad.querySelector('[data-arrow]')).toBeNull();
    // Nothing more happens on a finished letter.
    trace(pad, glyph.strokes[0] ?? '');
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onStroke).toHaveBeenCalledTimes(glyph.strokes.length);
  });

  it('the headline is the last thing traced on a letter', () => {
    const { pad, glyph } = show('म');
    for (const stroke of glyph.strokes.slice(0, -1)) trace(pad, stroke);
    const last = pad.querySelector('[data-state="now"]');
    expect(last?.getAttribute('d')).toBe(glyph.strokes[glyph.strokes.length - 1]);
    expect(last?.getAttribute('d')).toMatch(/^M [\d.]+ 55 L [\d.]+ 55$/);
  });

  it('a finger that goes down away from the start dot draws nothing', () => {
    const { pad, onStroke } = show('क');
    drag(pad, [[130, 190], [100, 150], [60, 120]], false);
    expect(pad.querySelector('[data-finger]')).toBeNull();
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(pad.querySelector('[data-finger-gone]')).toBeNull();
    expect(pad.getAttribute('data-done')).toBe('0');
    expect(onStroke).not.toHaveBeenCalled();
  });

  it('a later stroke cannot be traced first: order is kept', () => {
    const { pad, glyph } = show('क');
    trace(pad, glyph.strokes[1] ?? '');
    trace(pad, glyph.strokes[3] ?? '');
    expect(pad.getAttribute('data-done')).toBe('0');
    expect(states(pad)).toEqual(['now', 'later', 'later', 'later']);
  });

  it('a line that starts right and wanders off just goes away: no cross, no alert, and the stroke waits', () => {
    const { pad, glyph, onStroke } = show('प');
    const start = startOf(glyph.strokes[0] ?? '');
    drag(pad, [[start.x, start.y], [start.x + 30, start.y + 10], [start.x + 80, start.y + 20]], false);
    expect(pad.querySelector('[data-finger]')).not.toBeNull();
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(pad.querySelector('[data-finger]')).toBeNull();
    expect(pad.querySelector('[data-finger-gone]')).not.toBeNull();
    expect(pad.getAttribute('data-done')).toBe('0');
    expect(onStroke).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    // The same stroke can be tried again straight away.
    trace(pad, glyph.strokes[0] ?? '');
    expect(pad.getAttribute('data-done')).toBe('1');
    expect(pad.querySelector('[data-finger-gone]')).toBeNull();
  });

  it('a stroke is taken the moment it is followed to its end, before the finger lifts', () => {
    const { pad, glyph } = show('र');
    const points = strokeSamples(glyph.strokes[0] ?? '').filter((_, i, all) => i % 4 === 0 || i === all.length - 1);
    drag(pad, points, false);
    expect(pad.getAttribute('data-done')).toBe('1');
    // The finger still moving, and lifting, does not start or spoil the next stroke.
    fireEvent.pointerMove(pad, { pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(pad.getAttribute('data-done')).toBe('1');
    expect(pad.querySelector('[data-finger-gone]')).toBeNull();
  });

  it('a cancelled touch is a lifted finger: nothing is stuck', () => {
    const { pad, glyph } = show('र');
    const start = startOf(glyph.strokes[0] ?? '');
    drag(pad, [[start.x, start.y], [start.x, start.y + 10]], false);
    fireEvent.pointerCancel(pad, { pointerId: 1 });
    expect(pad.querySelector('[data-finger]')).toBeNull();
    trace(pad, glyph.strokes[0] ?? '');
    expect(pad.getAttribute('data-done')).toBe('1');
  });

  it('a dot is traced with a touch, and a vowel sign shows its dotted circle and headline, which are never traced', () => {
    const { pad, onDone, glyph } = show('ँ');
    expect(pad.querySelectorAll('[data-guide]')).toHaveLength(2);
    expect(pad.querySelectorAll('[data-stroke]')).toHaveLength(2);
    trace(pad, glyph.strokes[0] ?? '');
    expect(states(pad)).toEqual(['done', 'now']);
    expect(pad.querySelector('[data-arrow]')).toBeNull(); // a dot has no arrow
    trace(pad, glyph.strokes[1] ?? '');
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('every Hindi glyph can be traced from first stroke to last', () => {
    for (const key of Object.keys(HINDI_STROKES)) {
      const { pad, onDone, glyph } = show(key);
      for (const stroke of glyph.strokes) trace(pad, stroke);
      expect(pad.getAttribute('data-done'), key).toBe(String(glyph.strokes.length));
      expect(onDone, key).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });

  it('traces Latin letters too, on their three lines', () => {
    const { pad, onDone, glyph } = show('A', 'latin');
    expect(pad.getAttribute('viewBox')).toBe(`${-ROOM} ${-ROOM} ${glyph.width + ROOM * 2} ${150 + ROOM * 2}`);
    for (const stroke of glyph.strokes) trace(pad, stroke);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('finds the finger on a real screen: the drawing is fitted and centred inside the element', () => {
    const { pad, glyph } = show('र');
    const width = glyph.width + ROOM * 2;
    // Twice as big as the drawing, with spare room at the sides, 100 from the left and 50 from the top.
    const scale = 2;
    pad.getBoundingClientRect = () => ({ left: 100, top: 50, width: width * scale + 200, height: (215 + ROOM * 2) * scale, right: 0, bottom: 0, x: 100, y: 50, toJSON: () => ({}) });
    const onScreen = (x: number, y: number) => ({ pointerId: 1, clientX: 100 + 100 + (x + ROOM) * scale, clientY: 50 + (y + ROOM) * scale });
    const points = strokeSamples(glyph.strokes[0] ?? '').filter((_, i, all) => i % 4 === 0 || i === all.length - 1);
    const [first, ...rest] = points;
    fireEvent.pointerDown(pad, onScreen(first?.[0] ?? 0, first?.[1] ?? 0));
    for (const [x, y] of rest) fireEvent.pointerMove(pad, onScreen(x, y));
    fireEvent.pointerUp(pad, { pointerId: 1 });
    expect(pad.getAttribute('data-done')).toBe('1');
  });

  it('has its three forms: drawn in, a still fade in Calm mode and Reduce Motion, and nothing animated on a slow device', () => {
    const css = readFileSync('src/components/TracePad.module.css', 'utf8');
    expect(css).toMatch(/touch-action:\s*none/);
    expect(css).toMatch(/\.done\s*\{[^}]*animation:\s*trace-draw/);
    expect(css).toMatch(/\.start\s*\{[^}]*animation:\s*trace-pulse[^;]*infinite/);
    expect(css).toMatch(/:global\(:root\[data-calm\]\) \.done\s*\{\s*animation-name:\s*trace-fade/);
    expect(css).toMatch(/:global\(:root\[data-calm\]\) \.start\s*\{\s*animation:\s*none/);
    const reduced = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(reduced).toMatch(/\.done\s*\{\s*animation:\s*trace-fade/);
    expect(reduced).toMatch(/\.start\s*\{\s*animation:\s*none/);
    expect(css).toMatch(/:global\(:root\[data-lowfx\]\) \.done,\s*:global\(:root\[data-lowfx\]\) \.start\s*\{\s*animation:\s*none/);
    expect(css).toMatch(/min-height:\s*calc\(var\(--tap-min\) \* 3\)/);
  });
});
