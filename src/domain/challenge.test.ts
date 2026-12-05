import { describe, expect, it } from 'vitest';
import { upcomingChallenges } from './challenge';
import { cycleInfo } from './cycle';
import type { WeekPlan } from './plan';
import type { WeekVolume } from './volume';

const vol = (km: number): WeekVolume =>
  ({ baseKm: km, km, light: null, preEvent: false, eventWeek: false, backToBack: false, destinationKm: 50, notes: [] }) as WeekVolume;
const plan = (week: string, longDay: string): WeekPlan => ({
  week,
  sessions: [{ id: 'long', kind: 'long_walk', day: longDay, plannedDay: longDay }],
  volume: vol(40),
});

describe('upcoming challenges', () => {
  it('the real day and km when the week has a plan; estimates later, on your usual long-walk day', () => {
    const next = upcomingChallenges({
      today: '2026-12-16',
      thisMonday: '2026-12-14',
      cycle: null, // no cycle: each month's last week
      moves: {},
      plans: [
        { plan: plan('2026-12-14', '2026-12-19'), challengeKm: 8 },
        { plan: plan('2026-12-21', '2026-12-26'), challengeKm: 12 },
      ],
      estimateKm: 12.4,
      paceSPerM: 0.72,
      doneWeeks: [],
    });
    expect(next).toEqual([
      { week: '2026-12-21', day: '2026-12-26', km: 12, minutes: 150, confirmed: true }, // 144 min → 2 h 30
      { week: '2027-01-25', day: '2027-01-30', km: 12.4, minutes: 150, confirmed: false }, // Saturday, like this week's
      { week: '2027-02-22', day: '2027-02-27', km: 12.4, minutes: 150, confirmed: false },
    ]);
  });

  it('follows the cycle and your moves, and skips a challenge already done', () => {
    const cycle = cycleInfo([], ['2026-10-05', '2026-11-02', '2026-11-30'], 28);
    const next = upcomingChallenges({
      today: '2026-12-01',
      thisMonday: '2026-11-30',
      cycle,
      moves: { '2027-01': '2027-01-11' },
      plans: [],
      estimateKm: 10,
      paceSPerM: 0.72,
      doneWeeks: [],
      count: 2,
    });
    expect(next.map((c) => c.week)).toEqual(['2026-12-07', '2027-01-11']);
    const after = upcomingChallenges({
      today: '2026-12-01', thisMonday: '2026-11-30', cycle, moves: {}, plans: [], estimateKm: 10, paceSPerM: 0.72,
      doneWeeks: ['2026-12-07'], count: 1,
    });
    expect(after[0].week).not.toBe('2026-12-07');
  });
});
