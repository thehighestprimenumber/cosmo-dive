import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, mondayOf, startOfDay, weekday } from './dates';
import { goalTitle } from './format';
import { generateGoal, isRecoveryWeek, kindForDay, PLAN_VERSION } from './generator';
import { dedupeActivities, measure, progressOf } from './progress';
import { computeStreak } from './streak';
import { DEFAULT_SETTINGS, type Activity, type DayResult, type DayStatus, type Settings } from './types';
import { secondsInZone, zoneOf } from './zones';

const settings: Settings = { ...DEFAULT_SETTINGS, startDate: '2026-11-02', onboarded: true };

function act(date: string, opts: Partial<Activity> & { hourStart?: number; minutes?: number } = {}): Activity {
  const start = startOfDay(date).getTime() + (opts.hourStart ?? 9) * 3_600_000;
  const minutes = opts.minutes ?? 30;
  return {
    id: `${date}-${opts.hourStart ?? 9}-${opts.sport ?? 'walk'}`,
    sport: 'walk',
    start,
    end: start + minutes * 60_000,
    durationS: minutes * 60,
    distanceM: 3000,
    hr: [],
    origin: 'test',
    ...opts,
  };
}

describe('dates', () => {
  it('handles weekdays and ranges', () => {
    expect(weekday('2026-11-19')).toBe(4); // Thursday
    expect(mondayOf('2026-11-19')).toBe('2026-11-16');
    expect(mondayOf('2026-11-16')).toBe('2026-11-16');
    expect(mondayOf('2026-11-22')).toBe('2026-11-16'); // Sunday
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
  });
});

describe('zones', () => {
  it('classifies bpm by % of max', () => {
    expect(zoneOf(100, 200)).toBe(1);
    expect(zoneOf(125, 200)).toBe(2);
    expect(zoneOf(99, 200)).toBe(0);
    expect(zoneOf(195, 200)).toBe(5);
  });

  it('counts time between samples and caps gaps', () => {
    const t0 = 0;
    const samples = [
      { t: t0, bpm: 125 },
      { t: t0 + 30_000, bpm: 125 },
      { t: t0 + 60_000, bpm: 165 }, // zone 4 from here
      { t: t0 + 90_000, bpm: 125 },
      { t: t0 + 600_000, bpm: 125 }, // 8.5 min gap, capped at 60 s
    ];
    expect(secondsInZone(samples, 2, 200)).toBe(30 + 30 + 60);
    expect(secondsInZone(samples, 4, 200)).toBe(30);
  });
});

describe('progress', () => {
  it('counts rides at 1/rideFactor for distance goals', () => {
    const goal = { kind: 'distance' as const, meters: 5000, suggestedSport: 'walk' as const };
    const acts = [act('2026-11-19', { distanceM: 2000 }), act('2026-11-19', { sport: 'ride', distanceM: 9000, hourStart: 17 })];
    expect(measure(goal, acts, settings)).toBe(5000);
    expect(progressOf(goal, acts, settings).done).toBe(true);
  });

  it('adds up durations of any sport', () => {
    const goal = { kind: 'duration' as const, seconds: 3600 };
    const acts = [act('2026-11-19', { minutes: 20 }), act('2026-11-19', { sport: 'ride', minutes: 30, hourStart: 17 })];
    const p = progressOf(goal, acts, settings);
    expect(p.value).toBe(3000);
    expect(p.done).toBe(false);
  });

  it('drops overlapping duplicates', () => {
    const a = act('2026-11-19', { id: 'samsung', minutes: 40 });
    const b = act('2026-11-19', { id: 'other', minutes: 38 });
    const c = act('2026-11-19', { id: 'evening', hourStart: 18 });
    expect(dedupeActivities([a, b, c]).map((x) => x.id)).toEqual(['samsung', 'evening']);
  });
});

describe('format', () => {
  it('describes goals', () => {
    expect(goalTitle({ kind: 'distance', meters: 5000, suggestedSport: 'walk' }, settings)).toBe('Walk 5 km (or ride 15 km)');
    expect(goalTitle({ kind: 'duration', seconds: 2400 }, settings)).toBe('Move for 40 min');
    expect(goalTitle({ kind: 'hr_zone', zone: 2, seconds: 1200 }, settings)).toBe('20 min in Zone 2+');
  });
});

const v3 = (date: string, goal: DayResult['goal'], done: boolean, base: number, value = 0): DayResult => ({
  date,
  goal,
  value,
  done,
  planVersion: PLAN_VERSION,
  meta: { base, notes: [] },
});

/** First day on/after `from` whose goal type is `kind`. */
function dayOfKind(kind: string, from = '2026-11-18', hasHr = false): string {
  let d = from;
  while (kindForDay(d, hasHr) !== kind) d = addDays(d, 1);
  return d;
}

describe('generator', () => {
  it('gives every day a goal (rest days are flexible, not fixed)', () => {
    for (let i = 0; i < 14; i++) {
      const g = generateGoal({ date: addDays('2026-11-16', i), settings, activities: [], history: [] });
      expect(g.goal).not.toBeNull();
    }
  });

  it('is deterministic and mixes goal types across the week', () => {
    const week = Array.from({ length: 7 }, (_, i) => kindForDay(addDays('2026-11-16', i), true));
    expect(new Set(week).size).toBe(3);
    for (let i = 1; i < week.length; i++) expect(week[i]).not.toBe(week[i - 1]);
    expect(kindForDay('2026-11-19', true)).toBe(week[3]);
  });

  it('never picks heart rate goals without heart rate data', () => {
    for (let i = 0; i < 60; i++) expect(kindForDay(addDays('2026-11-02', i), false)).not.toBe('hr_zone');
  });

  it('starts from the most common total exercise per day, not the average workout', () => {
    const date = dayOfKind('distance');
    const acts: Activity[] = [];
    // 8 days around 5.5 km made of several outings, 3 short days, 1 huge day.
    for (let i = 0; i < 8; i++) {
      const d = addDays(date, -(i + 1) * 2);
      acts.push(act(d, { minutes: 25, distanceM: 2300 + i * 20 }));
      acts.push(act(d, { id: `${d}-b`, hourStart: 13, minutes: 12, distanceM: 1200 }));
      acts.push(act(d, { id: `${d}-c`, hourStart: 18, minutes: 20, distanceM: 2000 }));
    }
    ['2026-10-20', '2026-10-21', '2026-10-22'].forEach((d) => acts.push(act(d, { minutes: 20, distanceM: 1800 })));
    acts.push(act('2026-10-25', { minutes: 240, distanceM: 21000 }));
    // A day with only a 6-minute errand isn't an exercise day.
    acts.push(act('2026-10-26', { minutes: 6, distanceM: 500 }));

    const daily = generateGoal({ date, settings, activities: acts, history: [] });
    const meters = (daily.goal as { meters: number }).meters;
    expect(meters).toBeGreaterThanOrEqual(5500);
    expect(meters).toBeLessThanOrEqual(5700);
    expect(daily.meta?.notes.join(' ')).toContain('from 12 exercise days');
  });

  it('mode falls back to the median when nothing repeats', async () => {
    const { mostCommon } = await import('./generator');
    expect(mostCommon([1000, 5200, 5300, 5400, 9000], 500)).toBe(5300);
    expect(mostCommon([1000, 3000, 6000], 500)).toBe(3000);
  });

  it('looks back 90 days, not just the last 4 weeks', () => {
    const date = dayOfKind('distance');
    const acts = Array.from({ length: 9 }, (_, i) => act(addDays(date, -40 - i * 5), { minutes: 70, distanceM: 6500 }));
    const g = generateGoal({ date, settings, activities: acts, history: [] }).goal!;
    expect((g as { meters: number }).meters).toBe(6500);
  });

  it('never starts from goals made by older rules', () => {
    const date = dayOfKind('distance');
    const acts = Array.from({ length: 6 }, (_, i) => act(addDays(date, -(i + 1)), { minutes: 70, distanceM: 6000 }));
    const old: DayResult = {
      date: addDays(date, -1),
      goal: { kind: 'distance', meters: 2300, suggestedSport: 'walk' },
      value: 6000,
      done: true,
      planVersion: 2,
    };
    const g = generateGoal({ date, settings, activities: acts, history: [old] }).goal!;
    expect((g as { meters: number }).meters).toBeGreaterThanOrEqual(6000 * 0.9 * 0.9); // at most "lighter after a big day"
  });

  it('stays within 80–150% of your typical day', () => {
    const date = dayOfKind('distance');
    const acts = Array.from({ length: 6 }, (_, i) => act(addDays(date, -(i + 3)), { minutes: 70, distanceM: 6000 }));
    const spec = { kind: 'distance' as const, meters: 3000, suggestedSport: 'walk' as const };
    const g = generateGoal({ date, settings, activities: acts, history: [v3(addDays(date, -10), spec, true, 3000)] });
    expect((g.goal as { meters: number }).meters).toBe(4800);
  });

  it("progresses after successes and eases off after two misses (rest days aren't misses)", () => {
    const date = '2026-11-19';
    const kind = kindForDay(date, false);
    const spec: DayResult['goal'] =
      kind === 'distance' ? { kind, meters: 4000, suggestedSport: 'walk' } : { kind: 'duration', seconds: 1800 };
    const base = kind === 'distance' ? 4000 : 1800;
    const target = (h: DayResult[], statuses?: Map<string, DayStatus>) => {
      const g = generateGoal({ date, settings, activities: [], history: h, statuses }).goal!;
      return g.kind === 'distance' ? g.meters : (g as { seconds: number }).seconds;
    };
    const up = target([v3('2026-11-10', spec, true, base), v3('2026-11-12', spec, true, base), v3('2026-11-13', spec, true, base)]);
    expect(up).toBeGreaterThan(base);

    const twoOff = [v3('2026-11-17', spec, false, base), v3('2026-11-18', spec, false, base)];
    expect(target(twoOff, new Map([['2026-11-17', 'missed'], ['2026-11-18', 'missed']]))).toBeLessThan(base);
    expect(target(twoOff, new Map([['2026-11-17', 'rest'], ['2026-11-18', 'rest']]))).toBe(base);
  });

  it('goes a bit lighter the day after a big effort, without lowering the plan', () => {
    const date = '2026-11-19';
    const kind = kindForDay(date, false);
    const spec: DayResult['goal'] =
      kind === 'distance' ? { kind, meters: 5000, suggestedSport: 'walk' } : { kind: 'duration', seconds: 3000 };
    const base = kind === 'distance' ? 5000 : 3000;
    const other: DayResult['goal'] =
      kind === 'distance' ? { kind: 'duration', seconds: 1800 } : { kind: 'distance', meters: 5000, suggestedSport: 'walk' };
    const yesterdayBig = v3('2026-11-18', other, true, 1, (other!.kind === 'distance' ? 5000 : 1800) * 2);
    const g = generateGoal({ date, settings, activities: [], history: [v3('2026-11-11', spec, false, base), yesterdayBig] });
    const t = g.goal!.kind === 'distance' ? g.goal!.meters : (g.goal as { seconds: number }).seconds;
    expect(t).toBe(base * 0.9);
    expect(g.meta?.base).toBe(base);
    expect(g.meta?.notes.join(' ')).toContain('yesterday');
  });

  it('makes every 4th week a recovery week', () => {
    expect(isRecoveryWeek('2026-11-19', settings.startDate)).toBe(false);
    expect(isRecoveryWeek('2026-11-23', settings.startDate)).toBe(true); // week 4
    expect(isRecoveryWeek('2026-11-30', settings.startDate)).toBe(false);
  });
});

describe('streak with flexible rest days', () => {
  const goal = { kind: 'duration' as const, seconds: 1800 };
  const day = (date: string, done: boolean): DayResult => ({ date, goal, value: 0, done });

  it('uses rest days for skipped days, then breaks the streak', () => {
    // Week of Mon 16 Nov, 2 rest days.
    const s = computeStreak(
      [day('2026-11-16', true), day('2026-11-17', false), day('2026-11-18', false), day('2026-11-19', false), day('2026-11-20', true)],
      '2026-11-21',
      2,
    );
    expect(s.statuses.get('2026-11-17')).toBe('rest');
    expect(s.statuses.get('2026-11-18')).toBe('rest');
    expect(s.statuses.get('2026-11-19')).toBe('missed');
    expect(s.current).toBe(1);
    expect(s.restLeftThisWeek).toBe(0);
  });

  it('training on a day you meant to rest keeps the rest day for later', () => {
    const days = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'].map((d) => day(d, true));
    const s = computeStreak([...days, day('2026-11-20', false)], '2026-11-21', 2);
    expect(s.current).toBe(4);
    expect(s.statuses.get('2026-11-20')).toBe('rest');
    expect(s.restLeftThisWeek).toBe(1);
  });

  it('rest allowance resets every Monday and today stays pending', () => {
    const s = computeStreak(
      [day('2026-11-21', false), day('2026-11-22', false), day('2026-11-23', false), day('2026-11-24', false)],
      '2026-11-24',
      2,
    );
    expect(['rest', 'rest', 'rest', 'pending']).toEqual(
      ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24'].map((d) => s.statuses.get(d)),
    );
    expect(s.restLeftThisWeek).toBe(1);
  });

  it('earns a freeze every 7 done days and spends it on a miss', () => {
    const days: DayResult[] = [];
    for (let i = 0; i < 7; i++) days.push(day(addDays('2026-11-01', i), true));
    days.push(day('2026-11-08', false));
    days.push(day('2026-11-09', true));
    days.push(day('2026-11-10', false));
    const s = computeStreak(days, '2026-11-11', 0);
    expect(s.statuses.get('2026-11-08')).toBe('frozen');
    expect(s.statuses.get('2026-11-10')).toBe('missed');
    expect(s.current).toBe(0);
    expect(s.longest).toBe(8);
  });

  it('keeps old fixed rest days (no goal) as rest', () => {
    const s = computeStreak([day('2026-11-16', true), { date: '2026-11-17', goal: null, value: 0, done: false }], '2026-11-18', 0);
    expect(s.statuses.get('2026-11-17')).toBe('rest');
    expect(s.current).toBe(1);
  });
});

describe('weekSummary', () => {
  it('counts done days against 7 minus your rest days', async () => {
    const { weekSummary } = await import('./summary');
    const statuses = new Map<string, DayStatus>([
      ['2026-11-16', 'done'],
      ['2026-11-17', 'rest'],
      ['2026-11-18', 'done'],
      ['2026-11-19', 'pending'],
    ]);
    const s = weekSummary(statuses, '2026-11-19', 2, '2026-11-02');
    expect(s.days.map((d) => d.status)).toEqual(['done', 'rest', 'done', 'pending', 'future', 'future', 'future']);
    expect(s).toMatchObject({ done: 2, planned: 5, restUsed: 1 });
  });

  it('ignores days before the plan started', async () => {
    const { weekSummary } = await import('./summary');
    const s = weekSummary(new Map([['2026-11-19', 'pending']]), '2026-11-19', 2, '2026-11-19');
    expect(s.planned).toBe(4); // Thu–Sun
    expect(s.days[0].status).toBe('none');
  });
});

describe('readiness', () => {
  const nights = (n: number, sleepH: number, hr: number, before = '2026-11-19') =>
    Array.from({ length: n }, (_, i) => ({ date: addDays(before, -(i + 1)), sleepS: sleepH * 3600, lowHr: hr }));

  it('is unknown without last night', async () => {
    const { readinessFor } = await import('./readiness');
    expect(readinessFor('2026-11-19', nights(10, 7, 55)).level).toBe('unknown');
  });

  it('goes easier after a short night or a raised resting heart rate', async () => {
    const { readinessFor } = await import('./readiness');
    const short = readinessFor('2026-11-19', [...nights(10, 7, 55), { date: '2026-11-19', sleepS: 5 * 3600, lowHr: 55 }]);
    expect(short).toMatchObject({ level: 'low', factor: 0.85 });
    expect(short.notes[0]).toContain('usually sleep 7 h');
    const hr = readinessFor('2026-11-19', [...nights(10, 7, 55), { date: '2026-11-19', sleepS: 7 * 3600, lowHr: 61 }]);
    expect(hr.level).toBe('low');
    expect(hr.notes[0]).toContain('61 bpm (usually 55)');
  });

  it('adds a little when well rested, and is normal otherwise', async () => {
    const { readinessFor } = await import('./readiness');
    expect(readinessFor('2026-11-19', [...nights(10, 7, 55), { date: '2026-11-19', sleepS: 7.5 * 3600, lowHr: 52 }]).level).toBe('high');
    expect(readinessFor('2026-11-19', [...nights(10, 7, 55), { date: '2026-11-19', sleepS: 7 * 3600, lowHr: 55 }]).level).toBe('normal');
  });

  it('only changes today, not the plan', async () => {
    const { readinessFor } = await import('./readiness');
    const date = '2026-11-19';
    const acts = Array.from({ length: 6 }, (_, i) => act(addDays(date, -(i + 3)), { minutes: 60, distanceM: 6000 }));
    const tired = readinessFor(date, [...nights(10, 7, 55, date), { date, sleepS: 4 * 3600, lowHr: 55 }]);
    const normal = generateGoal({ date, settings, activities: acts, history: [] });
    const easy = generateGoal({ date, settings, activities: acts, history: [], readiness: tired });
    const t = (g: typeof normal) => (g.goal!.kind === 'distance' ? g.goal!.meters : (g.goal as { seconds: number }).seconds);
    expect(t(easy)).toBeLessThan(t(normal));
    expect(easy.meta?.base).toBe(normal.meta?.base);
    expect(easy.meta?.readiness).toBe('low');
  });

  it('takes a robust low point of heart rate', async () => {
    const { lowPoint } = await import('./readiness');
    expect(lowPoint([40, ...Array.from({ length: 30 }, (_, i) => 55 + i)])).toBe(57); // the lone 40 is ignored
    expect(lowPoint([50, 60])).toBeNull();
  });
});

describe('usual start time', () => {
  it('is the median first start time per day over 4 weeks', async () => {
    const { usualStartTime, nudgeTime } = await import('./habits');
    const acts = [17, 18, 18, 19, 20].map((h, i) => act(addDays('2026-11-19', -(i + 1)), { hourStart: h, minutes: 40 }));
    // A short errand earlier in the day doesn't count; neither does a second walk later.
    acts.push(act('2026-11-18', { id: 'errand', hourStart: 9, minutes: 8 }));
    acts.push(act('2026-11-18', { id: 'second', hourStart: 21, minutes: 40 }));
    const usual = usualStartTime(acts, '2026-11-19');
    expect(usual).toEqual({ hour: 18, minute: 0 });
    expect(nudgeTime(usual!)).toEqual({ hour: 17, minute: 30 });
  });

  it('needs at least 5 days of data', async () => {
    const { usualStartTime } = await import('./habits');
    const acts = [17, 18].map((h, i) => act(addDays('2026-11-19', -(i + 1)), { hourStart: h, minutes: 40 }));
    expect(usualStartTime(acts, '2026-11-19')).toBeNull();
  });
});

describe('other sports (e.g. kayak)', () => {
  const kayak = act('2026-11-19', {
    id: 'kayak',
    sport: 'other',
    label: 'paddling',
    minutes: 90,
    distanceM: 8000,
    hr: Array.from({ length: 91 }, (_, i) => ({ t: startOfDay('2026-11-19').getTime() + 9 * 3_600_000 + i * 60_000, bpm: 120 })),
  });

  it('count for time and heart rate goals, not distance', () => {
    expect(measure({ kind: 'duration', seconds: 3600 }, [kayak], settings)).toBe(90 * 60);
    expect(measure({ kind: 'hr_zone', zone: 2, seconds: 600 }, [kayak], settings)).toBeGreaterThan(80 * 60); // 120 bpm = Z2 at max 185
    expect(measure({ kind: 'distance', meters: 5000, suggestedSport: 'walk' }, [kayak], settings)).toBe(0);
  });

  it('runs count as walking distance', () => {
    const run = act('2026-11-19', { id: 'run', sport: 'walk', label: 'running', minutes: 30, distanceM: 5000 });
    expect(measure({ kind: 'distance', meters: 5000, suggestedSport: 'walk' }, [run], settings)).toBe(5000);
  });

  it('you can pick today\'s goal type', () => {
    const date = dayOfKind('distance');
    const g = generateGoal({ date, settings, activities: [], history: [], kind: 'duration' });
    expect(g.goal?.kind).toBe('duration');
    expect(g.meta?.notes[0]).toContain('You picked');
  });
});

describe('aim: average km per day', () => {
  const aimSettings = { ...settings, dailyTargetKm: 5, restDaysPerWeek: 2 };
  // Mostly short days: the "most common day" is ~2.3 km.
  const shortDays = (date: string) =>
    Array.from({ length: 10 }, (_, i) => act(addDays(date, -(i + 1)), { minutes: 28, distanceM: 2300 }));
  const meters = (g: { goal: DayResult['goal'] }) => (g.goal as { meters: number }).meters;

  it('needs aim × 7 / training days on a training day; time goals use your walking pace', async () => {
    const { aimPerTrainingDay, walkingPace } = await import('./aim');
    expect(aimPerTrainingDay('distance', aimSettings, [])).toBe(7000);
    const walks = [1, 2, 3].map((i) => act(addDays('2026-11-19', -i), { minutes: 60, distanceM: 5000 })); // 12 min/km
    expect(walkingPace(walks)).toBeCloseTo(0.72);
    expect(aimPerTrainingDay('duration', aimSettings, walks)).toBeCloseTo(7000 * 0.72);
    expect(aimPerTrainingDay('distance', { ...aimSettings, dailyTargetKm: null }, [])).toBeNull();
  });

  it('starts at 60% of the aim at least, even if your history is lower', () => {
    const date = dayOfKind('distance');
    expect(meters(generateGoal({ date, settings, activities: shortDays(date), history: [] }))).toBe(2300);
    const g = generateGoal({ date, settings: aimSettings, activities: shortDays(date), history: [] });
    expect(meters(g)).toBe(4200);
    expect(g.meta?.notes.join(' ')).toContain('Aim: 5 km a day');
  });

  it('steps up 10% per completed goal of the same type, holds after a miss, stops at the aim', () => {
    const date = dayOfKind('distance');
    const spec = { kind: 'distance' as const, meters: 4200, suggestedSport: 'walk' as const };
    const prev = (done: boolean, base: number) => v3(addDays(date, -3), spec, done, base);
    const at = (h: DayResult[]) =>
      generateGoal({ date, settings: aimSettings, activities: shortDays(date), history: h }).meta!.base;
    expect(at([prev(true, 4200)])).toBe(4600); // 4620 rounded to 0.1 km
    expect(at([prev(false, 4200)])).toBe(4200);
    expect(at([prev(true, 6800)])).toBe(7000); // not held back by your 2.3 km history
  });

  it('averages every day of the last 2 weeks', async () => {
    const { dailyAverageKm } = await import('./aim');
    const acts = [act('2026-11-19', { distanceM: 7000 }), act('2026-11-10', { distanceM: 7000 }), act('2026-11-01', { distanceM: 9000 })];
    expect(dailyAverageKm(acts, '2026-11-19', 3)).toBe(1);
  });
});

describe('raising the aim', () => {
  it('suggests +10% rounded to 0.5 km, at least +0.5 km', async () => {
    const { nextAim } = await import('./aim');
    expect(nextAim(5)).toBe(5.5);
    expect(nextAim(7)).toBe(7.5);
    expect(nextAim(10)).toBe(11);
  });

  it('only once you average your aim, and not while snoozed', async () => {
    const { aimSuggestion } = await import('./aim');
    expect(aimSuggestion(5, 4.9, '2026-11-20', null)).toBeNull();
    expect(aimSuggestion(5, 5.1, '2026-11-20', null)).toBe(5.5);
    expect(aimSuggestion(5, 5.1, '2026-11-20', '2026-11-27')).toBeNull();
    expect(aimSuggestion(5, 5.1, '2026-11-27', '2026-11-27')).toBe(5.5);
    expect(aimSuggestion(null, 9, '2026-11-20', null)).toBeNull();
  });
});

describe('dance and other workouts without distance', () => {
  it('count their time as walking km at your pace; strength and yoga do not', async () => {
    const { withMovementKm, walkEquivalentMeters, measure } = await import('./progress');
    const w = (label: string, min: number): Activity => ({
      id: label, sport: 'other', label, start: 0, end: min * 60_000, durationS: min * 60, distanceM: null, hr: [], origin: 't',
    });
    const [dance, strength, yoga] = withMovementKm([w('dancing', 60), w('strength training', 40), w('yoga', 30)], 0.72);
    expect(walkEquivalentMeters(dance, 3)).toBe(5000); // 60 min at 12 min/km
    expect(walkEquivalentMeters(strength, 3)).toBe(0);
    expect(walkEquivalentMeters(yoga, 3)).toBe(0);
    expect(measure({ kind: 'distance', meters: 4000, suggestedSport: 'walk' }, [dance], { rideFactor: 3, maxHr: 185 })).toBe(5000);
  });
});
