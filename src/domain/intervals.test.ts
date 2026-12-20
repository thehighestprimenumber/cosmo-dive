import { describe, expect, it } from 'vitest';
import { heartMinutes, intervalsGoal, intervalsTarget, LEVELS, nextLevel, sessionSeconds } from './intervals';
import { measure } from './progress';
import type { Activity } from './types';

const MAX = 180; // Z2 ≥ 108, Z3 ≥ 126, Z4 ≥ 144
function act(day: string, minutesAt: [number, number][]): Activity {
  const start = new Date(day + 'T08:00:00').getTime();
  const hr = [];
  let t = start;
  for (const [min, bpm] of minutesAt) {
    for (let i = 0; i < min * 6; i++) {
      hr.push({ t, bpm });
      t += 10_000;
    }
  }
  hr.push({ t, bpm: 90 });
  return { id: day, sport: 'walk', start, end: t, durationS: (t - start) / 1000, distanceM: 3000, hr, origin: 'test' };
}

describe('intervals', () => {
  it('starts very gently in Zone 3 and ends at 4×4 in Zone 4', () => {
    expect(intervalsGoal(0)).toMatchObject({ zone: 3, reps: 3, workS: 120 });
    expect(intervalsGoal(99)).toMatchObject({ zone: 4, reps: 4, workS: 240 });
    expect(sessionSeconds(intervalsGoal(0))).toBe(600 + 360 + 360 + 300);
    expect(LEVELS.length).toBe(17);
  });

  it('moves up one step after 2 sessions done, not after missed ones', () => {
    expect(nextLevel([], '2026-12-20')).toBe(0);
    expect(nextLevel([{ date: '2026-12-10', level: 0, done: true }], '2026-12-20')).toBe(0);
    expect(nextLevel([{ date: '2026-12-03', level: 0, done: true }, { date: '2026-12-10', level: 0, done: false }], '2026-12-17')).toBe(0);
    expect(nextLevel([{ date: '2026-12-03', level: 0, done: true }, { date: '2026-12-10', level: 0, done: true }], '2026-12-17')).toBe(1);
  });

  it('goes back one step after 3 weeks off', () => {
    expect(nextLevel([{ date: '2026-11-01', level: 5, done: false }], '2026-12-20')).toBe(4);
    expect(nextLevel([{ date: '2026-11-01', level: 0, done: false }], '2026-12-20')).toBe(0);
  });

  it('counts time at the zone or above, 75% completes it', () => {
    const g = intervalsGoal(0); // 3 × 2′ in Z3 → 270 s
    expect(intervalsTarget(g)).toBe(270);
    const a = act('2026-12-20', [[10, 100], [2, 130], [3, 110], [2, 150], [3, 110], [2, 128]]);
    expect(measure(g, [a], { rideFactor: 0.5, maxHr: MAX })).toBe(360);
  });

  it('heart minutes: Zone 2–3 plus Zone 4+ counted twice', () => {
    const a = act('2026-12-15', [[20, 115], [10, 135], [5, 150], [5, 90]]);
    const h = heartMinutes([a], '2026-12-14', MAX);
    expect(h).toEqual({ moderate: 30, vigorous: 5, total: 40 });
    expect(heartMinutes([a], '2026-12-21', MAX).total).toBe(0);
  });
});
