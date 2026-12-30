import { describe, expect, it } from 'vitest';
import {
  activityHeart,
  cardioSplit,
  challengeHeart,
  heartWorth,
  monthHeartTarget,
  planCardioWeek,
  rebalancedDayHeart,
  sizeCardioGoal,
} from './cardio';
import type { Activity } from './types';

const MAX = 180; // Z2 ≥ 108, Z4 ≥ 144
function act(minutesAt: [number, number][], extra: Partial<Activity> = {}): Activity {
  const start = new Date('2026-12-15T08:00:00').getTime();
  const hr = [];
  let t = start;
  for (const [min, bpm] of minutesAt) {
    for (let i = 0; i < min * 6; i++) {
      hr.push({ t, bpm });
      t += 10_000;
    }
  }
  hr.push({ t, bpm: 90 });
  return { id: 'a', sport: 'walk', start, end: t, durationS: (t - start) / 1000, distanceM: 3000, hr, origin: 'test', ...extra };
}

describe('heart minutes', () => {
  it('Zone 2–3 count 1, Zone 4+ count 2', () => {
    const h = activityHeart(act([[10, 100], [20, 120], [5, 150]]), MAX);
    expect(h.moderate).toBeCloseTo(20);
    expect(h.vigorous).toBeCloseTo(5);
    expect(h.total).toBeCloseTo(30);
  });
  it('without heart rate: half the time of a cardio workout, nothing for yoga', () => {
    expect(activityHeart({ ...act([]), hr: [], durationS: 3600 }, MAX)).toMatchObject({ total: 30, estimated: true });
    expect(activityHeart({ ...act([]), hr: [], durationS: 3600, sport: 'other', label: 'yoga' }, MAX).total).toBe(0);
  });
});

describe('the week', () => {
  const settings = { startDate: '2026-11-02' };
  it('starts from your typical week, grows at most 10% toward 150, then holds', () => {
    const w1 = planCardioWeek({ monday: '2026-11-02', settings, start: 90, prev: null, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(w1.target).toBe(90);
    const w2 = planCardioWeek({ monday: '2026-11-09', settings, start: 90, prev: { week: w1, actual: 95 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(w2.base).toBe(99);
    const top = planCardioWeek({ monday: '2026-11-09', settings, start: 90, prev: { week: { ...w1, base: 148 }, actual: 160 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(top.base).toBe(150);
  });
  it('past 150 it keeps growing, gently (+5%), up to the WHO’s 300', () => {
    const first = planCardioWeek({ monday: '2026-11-02', settings, start: 238, prev: null, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(first.target).toBe(240);
    expect(first.destination).toBe(300);
    const next = planCardioWeek({ monday: '2026-11-09', settings, start: 238, prev: { week: first, actual: 240 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(next.base).toBe(250);
    const top = planCardioWeek({ monday: '2026-11-09', settings, start: 238, prev: { week: { ...first, base: 295 }, actual: 300 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(top.base).toBe(300);
    expect(top.notes.join(' ')).toContain('holds there');
  });
  it('holds after a short week, eases off after a very short one, lighter with your period', () => {
    const prev = planCardioWeek({ monday: '2026-11-02', settings, start: 100, prev: null, periodWeek: false, lastWeekHardest: null, recent: null });
    const hold = planCardioWeek({ monday: '2026-11-09', settings, start: 100, prev: { week: prev, actual: 75 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(hold.base).toBe(100);
    const ease = planCardioWeek({ monday: '2026-11-09', settings, start: 100, prev: { week: prev, actual: 40 }, periodWeek: false, lastWeekHardest: null, recent: null });
    expect(ease.base).toBe(90);
    const light = planCardioWeek({ monday: '2026-11-09', settings, start: 100, prev: { week: prev, actual: 100 }, periodWeek: true, lastWeekHardest: null, recent: null });
    expect(light.light).toBe('period');
    expect(light.target).toBe(75);
  });
});

describe('coherence: days add up to the week, the month to its weeks', () => {
  it('key sessions plus regular days make the week', () => {
    const s = cardioSplit(150, 2, { long: true, intensity: true });
    expect(s.long + s.intensity + s.regular * s.regularDays).toBeCloseTo(150, -1);
  });
  it('the challenge is bigger but not taken from the other days', () => {
    const plain = cardioSplit(150, 2, { long: true, intensity: true });
    const c = challengeHeart(50, null, plain.long);
    expect(c).toBe(63);
    expect(cardioSplit(150, 2, { long: true, intensity: true }, c).regular).toBe(plain.regular);
    expect(challengeHeart(50, 55, plain.long)).toBe(61);
  });
  it('a day is a share of what is left, within bounds', () => {
    expect(rebalancedDayHeart({ planned: 25, target: 150, done: 50, keyLeft: 0, daysLeft: 4, keyDaysLeft: 0, restLeft: 0 })).toBe(25);
    expect(rebalancedDayHeart({ planned: 25, target: 150, done: 140, keyLeft: 0, daysLeft: 2, keyDaysLeft: 0, restLeft: 0 })).toBe(13);
  });
  it('every goal type is worth the same heart minutes', () => {
    for (const kind of ['heart_minutes', 'duration', 'hr_zone', 'distance'] as const) {
      const g = sizeCardioGoal(kind, 30, 0.75, 0.72);
      expect(heartWorth(g, 0.75, 0.72)).toBeGreaterThan(28);
      expect(heartWorth(g, 0.75, 0.72)).toBeLessThan(32);
    }
  });
  it('the month is its weeks, day by day', () => {
    expect(monthHeartTarget('2026-02', () => 140)).toBe(560);
  });
});
