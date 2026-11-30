import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlanPart } from '../../src/app/todaysPlan';
import { planProgress } from '../../src/app/todaysPlan';
import Character from '../../src/cast/Character';
import { CAST_NAMES } from '../../src/cast';
import { plantKindFor } from '../../src/components/plantKind';
import TodayPlan from '../../src/components/TodayPlan';
import { CATALOGUE } from '../../src/content/catalogue';
import { LADDERS } from '../../src/content/ladders';
import Garden from '../../src/garden/Garden';
import GardenStrip from '../../src/garden/GardenStrip';
import { layoutGarden } from '../../src/garden/layout';
import type { GardenPlace } from '../../src/garden/Signpost';
import { ALL_PLACES } from '../../src/garden/Signpost';
import type { Grade, SkillState } from '../../src/storage/schema';
import { newSkillState } from '../../src/storage/schema';
import { GARDEN } from '../../src/worlds/garden';

// Hindi in the garden and on home's cards (plan section 22): Parrot Grove, a fourth area with a parrot's perch, drawn
// only for a child with Hindi on; and Mithu the parrot on the Hindi part of today's plan.

const NOW = '2026-11-30T15:00:00.000Z';
const scored = (skillId: string, score: number): SkillState => ({ ...newSkillState('kid-1', skillId, NOW), attempts: 4, correct: 3, score, bestScore: score, masteredAt: score >= 100 ? NOW : null });
const PLAN: PlanPart[] = [
  { kind: 'keepGoing', subject: 'math', skillId: 'M-K-A2', answered: 0, done: false },
  { kind: 'keepGoing', subject: 'hindi', skillId: 'H-1E2', answered: 3, done: false },
];
const day = { states: [scored('M-K-A2', 40), scored('H-1E1', 100), scored('H-1E2', 30)], plan: PLAN, reviewsDue: [] as string[] };
const calls = () => ({ onOpen: vi.fn(), onSkill: vi.fn(), onPlace: vi.fn(), onSpeak: vi.fn() });
const areas = (root: HTMLElement): (string | null)[] => [...root.querySelectorAll('[data-area]')].map((area) => area.getAttribute('data-area'));

describe('the garden', () => {
  it('has no Hindi area, landmark or plant for a child with Hindi off, even one who holds Hindi scores', () => {
    const { container } = render(<Garden grade={'K' as Grade} day={day} {...calls()} />);
    expect(areas(container)).toEqual(['math', 'ela', 'reasoning']);
    expect(container.querySelector('[data-landmark="perch"]')).toBeNull();
    expect(container.textContent).not.toContain('Parrot Grove');
    expect(container.innerHTML).not.toContain('H-1E');
    expect(container.querySelectorAll('[data-landmark]')).toHaveLength(3);
  });

  it('has Parrot Grove, with its perch and its plants, for a child with Hindi on', () => {
    const { container } = render(<Garden grade={'K' as Grade} hindi day={day} {...calls()} />);
    expect(areas(container)).toEqual(['math', 'ela', 'reasoning', 'hindi']);
    expect(container.querySelector('[data-area="hindi"] [data-landmark="perch"]')).not.toBeNull();
    expect(container.querySelector('[data-area="hindi"]')?.textContent).toContain('Parrot Grove');
    expect(container.querySelector('[data-area="hindi"] [data-subject="hindi"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-landmark]')).toHaveLength(4);
    // Its bed and plants are drawn when the child scrolls there (only what is near the screen is drawn): the layout
    // holds them, in the grove.
    const layout = layoutGarden({ grade: 'K', hindi: true, states: day.states, skills: CATALOGUE, ladders: LADDERS, plan: day.plan, reviewsDue: [] });
    const grove = layout.areas.find((area) => area.subject === 'hindi');
    // One bed for each track: the ear track, then the letters track.
    expect(grove?.beds.map((bed) => bed.id)).toEqual(['hindi-ear', 'hindi-letters']);
    expect(grove?.beds[1]?.plants.map((plant) => plant.skillId)).toEqual(LADDERS.find((ladder) => ladder.id === 'hindi-letters')?.skillIds);
    expect(grove?.beds[1]?.plants).toHaveLength(10);
    const plants = grove?.beds[0]?.plants ?? [];
    // One plant for each skill of the ear track, in ladder order; the first three are the ones this child has met.
    expect(plants).toHaveLength(26);
    expect(plants.map((plant) => plant.skillId)).toEqual(LADDERS.find((ladder) => ladder.id === 'hindi-ear')?.skillIds);
    expect(plants.slice(0, 3).map((plant) => [plant.skillId, plant.stage, plant.today])).toEqual([['H-1E1', 4, false], ['H-1E2', 2, true], ['H-1E3', 0, false]]);
    expect(plants.slice(3).every((plant) => plant.stage === 0 && !plant.today)).toBe(true);
    for (const plant of grove?.beds.flatMap((bed) => bed.plants) ?? []) expect(plant.x).toBeGreaterThan(grove?.x ?? Infinity);
    // The path's Hindi stone stands in front of its plant.
    expect(layout.stones.map((stone) => stone.skillId)).toEqual(['M-K-A2', 'H-1E2']);
  });

  it('the strip on home follows the switch too', () => {
    const off = render(<GardenStrip grade={'K' as Grade} day={day} skills={CATALOGUE} onOpen={vi.fn()} />);
    expect(off.container.querySelectorAll('[data-strip-plant^="H-"]')).toHaveLength(0);
    expect(off.container.innerHTML).not.toContain('H-1E');
    off.unmount();
    const on = render(<GardenStrip grade={'K' as Grade} hindi day={day} skills={CATALOGUE} onOpen={vi.fn()} />);
    // With Hindi on, the child's Hindi plants are among the strip's few.
    expect([...on.container.querySelectorAll('[data-strip-plant^="H-"]')].map((plant) => plant.getAttribute('data-strip-plant'))).toEqual(expect.arrayContaining(['H-1E1', 'H-1E2']));
  });

  it('each Hindi plant is one of the grove\'s four flowers, the same one beside its questions', () => {
    const kinds = GARDEN.home?.areas.hindi.kinds ?? [];
    expect(kinds.map((kind) => kind.id)).toEqual(['marigold', 'jasmine', 'hibiscus', 'lotus-pink']);
    for (const skill of CATALOGUE.filter((each) => each.subject === 'hindi')) expect(kinds).toContainEqual(plantKindFor(skill));
  });

  it('the signpost names the Hindi page only when the screen offers it', () => {
    expect(ALL_PLACES).not.toContain('subjects:hindi');
    const places: GardenPlace[] = ['subjects:math', 'subjects:hindi', 'stickers', 'switch'];
    const made = calls();
    render(<Garden grade={'K' as Grade} hindi day={day} places={places} {...made} />);
    fireEvent.click(screen.getByRole('button', { name: 'Places' }));
    const board = screen.getByRole('dialog', { name: 'Places' });
    expect([...board.querySelectorAll('[data-place]')].map((row) => row.getAttribute('data-place'))).toEqual(places);
    const row = board.querySelector('[data-place="subjects:hindi"]') as HTMLElement;
    expect(row.textContent).toBe('All Hindi skills');
    expect(row.getAttribute('data-marker')).toBe('hindi');
    fireEvent.click(row);
    expect(made.onPlace).toHaveBeenCalledWith('subjects:hindi');
  });
});

describe('today\'s plan', () => {
  it('the Hindi part is "Hindi practice", 10 answers, with Mithu on its card, and it counts in the goal', () => {
    render(<TodayPlan plan={PLAN} onOpen={vi.fn()} onSpeak={vi.fn()} look="cards" />);
    const plan = screen.getByRole('list', { name: "Today's plan" });
    expect(plan.textContent).toContain('Hindi practice');
    expect(plan.textContent).toContain('Find the colour · 3 of 10');
    expect(plan.querySelector('[data-character="mithu"]')).not.toBeNull();
    expect(planProgress(PLAN)).toEqual({ done: 3, goal: 20 });
  });
});

describe('Mithu', () => {
  it('is a parrot drawn in the cast\'s own style: a crest that flicks, wings for arms, a beak over its mouth', () => {
    expect(CAST_NAMES.mithu).toBe('Mithu');
    const { container } = render(<Character who="mithu" mood="talk" label="Mithu the parrot" />);
    const svg = container.querySelector('svg') as SVGSVGElement;
    expect(svg.dataset.character).toBe('mithu');
    expect(svg.getAttribute('aria-label')).toBe('Mithu the parrot');
    expect(svg.querySelector('[data-art="mithu"]')).not.toBeNull();
    // The signature part is the crest: three feathers, the outer two moved by the styles.
    expect(svg.querySelectorAll('[data-part="signature"] path')).toHaveLength(3);
    // While talking by itself it holds all four talking mouth shapes, as every friend does.
    expect(svg.dataset.mouth).toBe('talking');
    expect(svg.querySelectorAll('[data-talk-shape]')).toHaveLength(4);
  });

  it('takes a mouth shape from the voice, as the other friends do', () => {
    for (const shape of ['closed', 'small', 'round', 'wide'] as const) {
      const { container, unmount } = render(<Character who="mithu" talking={shape} />);
      expect((container.querySelector('svg') as SVGSVGElement).dataset.mouth).toBe(shape);
      unmount();
    }
  });
});
