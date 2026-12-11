import { describe, expect, it } from 'vitest';
import { movingSeconds } from './moving';
import { briskMeters } from './progress';
import type { Activity } from './types';

const T0 = Date.UTC(2026, 11, 10, 18, 0);
const min = (n: number) => n * 60_000;
const walk = (startMin: number, durMin: number, km: number, movingMin?: number): Activity => ({
  id: `w${startMin}`,
  sport: 'walk',
  start: T0 + min(startMin),
  end: T0 + min(startMin + durMin),
  durationS: durMin * 60,
  movingS: movingMin != null ? movingMin * 60 : null,
  distanceM: km * 1000,
  hr: [],
  origin: 'shealth',
});
const PACE_4_6 = 3600 / 4.6; // s per km

describe('moving time (Samsung’s “workout duration”)', () => {
  it('leaves out pause segments', () => {
    // 2:09:42 total with 32 min paused → 1:37:42
    expect(movingSeconds(T0, T0 + min(130), [{ start: T0 + min(60), end: T0 + min(92) }], [])).toBe(98 * 60);
  });
  it('without pauses, stretches of distance slower than 1.8 km/h are stops', () => {
    const recs = [
      { start: T0, end: T0 + min(30), m: 2500 },
      { start: T0 + min(30), end: T0 + min(60), m: 20 }, // café
      { start: T0 + min(60), end: T0 + min(90), m: 2500 },
    ];
    expect(movingSeconds(T0, T0 + min(90), [], recs)).toBe(60 * 60);
    expect(movingSeconds(T0, T0 + min(90), [], [recs[0]])).toBeNull(); // one coarse record says nothing
    expect(movingSeconds(T0, T0 + min(90), [], [])).toBeNull();
  });
});

describe('brisk walk', () => {
  it('counts the 8.29 km walk at 5.0 km/h while moving, though 3.8 km/h overall', () => {
    expect(briskMeters([walk(0, 130, 8.29)], PACE_4_6)).toBe(0); // the old way: pauses included
    expect(briskMeters([walk(0, 130, 8.29, 98)], PACE_4_6)).toBeCloseTo(8290);
  });
  it('a fast walk split in parts counts whole, short parts included', () => {
    const parts = [walk(0, 40, 3.4, 40), walk(45, 9, 0.7, 9), walk(60, 30, 2.5, 30)];
    expect(briskMeters(parts, PACE_4_6)).toBeCloseTo(6600);
    expect(briskMeters([walk(0, 60, 3, 60)], PACE_4_6)).toBe(0); // 3 km/h
  });
});
