import { describe, expect, it } from 'vitest';
import { loadGoals, migrate, setExtra } from '../data/db';
import { fakeDb } from '../test/fakeDb';
import { addDays, startOfDay, toDateKey } from '../domain/dates';
import { DEFAULT_SETTINGS, type Activity, type Settings } from '../domain/types';
import type { ActivitySource } from '../sources/ActivitySource';
import { refresh } from './sync';

function walk(date: string, minutes: number): Activity {
  const start = startOfDay(date).getTime() + 9 * 3_600_000;
  return {
    id: date,
    sport: 'walk',
    start,
    end: start + minutes * 60_000,
    durationS: minutes * 60,
    distanceM: minutes * 80,
    hr: [],
    origin: 'test',
  };
}

const sessionOnDay = (snap: { plan: { sessions: { day: string; dropped?: boolean }[] } }, d: string) =>
  snap.plan.sessions.some((x) => x.day === d && !x.dropped);

function sourceOf(acts: Activity[]): ActivitySource {
  return {
    name: 'test',
    status: async () => ({ state: 'ready' }),
    requestAccess: async () => true,
    getActivities: async (from, to) => acts.filter((a) => a.start >= from.getTime() && a.start < to.getTime()),
  };
}

const settings: Settings = { ...DEFAULT_SETTINGS, restDaysPerWeek: 2, startDate: '2026-11-02', onboarded: true, strengthInGoal: false, anySport: false };

describe('refresh', () => {
  it('back-fills one goal per day, never rewrites them, and builds a streak', async () => {
    const db = fakeDb();
    await migrate(db);
    // Short walks in October set the baseline; long walks in November beat every goal.
    const acts = Array.from({ length: 41 }, (_, i) => {
      const d = addDays('2026-10-01', i);
      return walk(d, d < '2026-11-01' ? 30 : 300);
    });
    const now = new Date(2026, 10, 10, 20, 0); // 10 Nov, evening

    const snap = await refresh(db, sourceOf(acts), settings, { now });
    const goals = await loadGoals(db, '2026-01-01', '2026-12-31');
    expect(goals.map((g) => g.date)).toEqual(Array.from({ length: 9 }, (_, i) => addDays('2026-11-02', i)));
    expect(snap.today).toBe('2026-11-10');
    expect(snap.todayProgress?.done).toBe(true);
    expect(snap.streak.current).toBe(9);
    expect(snap.streak.freezes).toBe(1);

    // A second refresh with different rules must not change stored goals.
    const before = JSON.stringify(goals);
    await refresh(db, sourceOf(acts), { ...settings, restDaysPerWeek: 0, rideFactor: 9 }, { now });
    expect(JSON.stringify(await loadGoals(db, '2026-01-01', '2026-12-31'))).toBe(before);
  });

  it('re-checks history when activities change (e.g. a deleted workout)', async () => {
    // No rest days, so the deleted workout's day is a miss.
    const noRest = { ...settings, restDaysPerWeek: 0 };
    const db = fakeDb();
    await migrate(db);
    const acts = Array.from({ length: 41 }, (_, i) => {
      const d = addDays('2026-10-01', i);
      return walk(d, d < '2026-11-01' ? 30 : 300);
    });
    const now = new Date(2026, 10, 10, 20, 0);
    await refresh(db, sourceOf(acts), noRest, { now });

    const without5th = acts.filter((a) => a.id !== '2026-11-05');
    const snap = await refresh(db, sourceOf(without5th), noRest, { now, fullRebuild: true });
    // 3 days done → 5th missed (no freeze yet) → 5 more done.
    expect(snap.days.get('2026-11-05')?.status).toBe('missed');
    expect(snap.streak.current).toBe(5);
    expect(snap.streak.longest).toBe(5);
  });

  it('leaves today pending rather than missed', async () => {
    const db = fakeDb();
    await migrate(db);
    const now = new Date(2026, 10, 2, 9, 0);
    const snap = await refresh(db, sourceOf([]), settings, { now });
    expect(toDateKey(now)).toBe('2026-11-02');
    expect(snap.days.get('2026-11-02')?.status).toBe('pending');
    expect(snap.streak.current).toBe(0);
  });

  it('replaces today\'s goal from older rules, unless it is already done', async () => {
    const { insertGoal } = await import('../data/db');
    const now = new Date(2026, 10, 10, 9, 0);
    const oldGoal = {
      date: '2026-11-10',
      goal: { kind: 'distance' as const, meters: 2300, suggestedSport: 'walk' as const },
      planVersion: 1,
    };

    // Not done yet → replaced by the current rules.
    const db = fakeDb();
    await migrate(db);
    await insertGoal(db, oldGoal);
    await refresh(db, sourceOf([]), { ...settings, startDate: '2026-11-10' }, { now });
    const [replaced] = await loadGoals(db, '2026-11-10', '2026-11-10');
    expect(replaced.planVersion).toBeGreaterThan(1);

    // Already done → kept exactly as it was.
    const db2 = fakeDb();
    await migrate(db2);
    await insertGoal(db2, oldGoal);
    await refresh(db2, sourceOf([walk('2026-11-10', 60)]), { ...settings, startDate: '2026-11-10' }, { now });
    const [kept] = await loadGoals(db2, '2026-11-10', '2026-11-10');
    expect(kept).toEqual(oldGoal);
  });

  it('days without the goal use the week\'s flexible rest days before breaking the streak', async () => {
    const db = fakeDb();
    await migrate(db);
    // Mon 9 – Fri 13 Nov: walk Mon, nothing Tue–Thu, walk Fri. Two rest days per week.
    // (Monday's walk isn't big enough for a recovery day.)
    const acts = [walk('2026-11-09', 70), walk('2026-11-13', 300)];
    const snap = await refresh(db, sourceOf(acts), { ...settings, startDate: '2026-11-09' }, {
      now: new Date(2026, 10, 13, 20, 0),
    });
    expect(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13'].map((d) => snap.days.get(d)?.status)).toEqual([
      'done',
      'rest',
      'rest',
      'missed',
      'done',
    ]);
    expect(snap.streak.current).toBe(1);
    expect(snap.streak.restLeftThisWeek).toBe(0);
    // Every day got a real goal, with reasons attached.
    const goals = await loadGoals(db, '2026-11-09', '2026-11-13');
    expect(goals.every((g) => g.goal !== null && g.meta && g.meta.notes.length > 0)).toBe(true);
  });

  it('redoes today\'s goal once last night\'s sleep arrives, using readiness', async () => {
    const db = fakeDb();
    await migrate(db);
    const date = '2026-11-19';
    const acts = Array.from({ length: 10 }, (_, i) => walk(addDays(date, -(i + 2)), 60));
    const usual = Array.from({ length: 10 }, (_, i) => ({ date: addDays(date, -(i + 1)), sleepS: 7 * 3600, lowHr: 55 }));
    let nights = usual;
    const source = { ...sourceOf(acts), getNights: async () => nights };
    const s = { ...settings, startDate: date };

    // 1 am: last night isn't over yet.
    const early = await refresh(db, source, s, { now: new Date(2026, 10, 19, 1, 0) });
    expect(early.todayReadiness).toBe('unknown');
    const before = early.todayGoal!;

    // 9 am: a 4-hour night has synced → today's goal is redone, lighter, and says why.
    nights = [...usual, { date, sleepS: 4 * 3600, lowHr: 55 }];
    const later = await refresh(db, source, s, { now: new Date(2026, 10, 19, 9, 0) });
    expect(later.todayReadiness).toBe('low');
    const t = (g: typeof before) => ('meters' in g! ? g!.meters : 'seconds' in g! ? g!.seconds : 0);
    expect(t(later.todayGoal!)).toBeLessThan(t(before));
    expect(later.todayNotes.join(' ')).toContain('Short night');
  });

  it('switching today to a time goal lets a kayak session complete it', async () => {
    const db = fakeDb();
    await migrate(db);
    const start = startOfDay('2026-11-19').getTime() + 10 * 3_600_000;
    const kayak = {
      id: 'kayak', sport: 'other' as const, label: 'paddling', start, end: start + 90 * 60_000,
      durationS: 90 * 60, distanceM: 8000, hr: [], origin: 'test',
    };
    const s = { ...settings, startDate: '2026-11-19' };
    const now = new Date(2026, 10, 19, 18, 0);
    await refresh(db, sourceOf([kayak]), s, { now });
    const snap = await refresh(db, sourceOf([kayak]), s, { now, regenerateToday: true, todayKind: 'duration' });
    expect(snap.todayGoal?.kind).toBe('duration');
    expect(snap.todayProgress?.done).toBe(true);
    expect(snap.days.get('2026-11-19')?.status).toBe('done');
  });

  it('an aim raises this month\'s challenge even if a lower one was already set', async () => {
    const db = fakeDb();
    await migrate(db);
    const now = new Date(2026, 10, 20, 9, 0);
    const s = { ...settings, startDate: '2026-11-20', monthTargets: { '2026-11': 40 } };
    expect((await refresh(db, sourceOf([]), s, { now })).game.monthTarget).toBe(40);
    const withAim = { ...s, dailyTargetKm: 5 };
    const snap = await refresh(db, sourceOf([]), withAim, { now });
    expect(snap.game.monthTarget).toBe(150);
    expect(snap.aim).toEqual({ km: 5, averageKm: 0, suggestion: null });
  });

  it('offers to raise the aim once your 14-day average reaches it', async () => {
    const db = fakeDb();
    await migrate(db);
    const now = new Date(2026, 10, 20, 20, 0);
    // 14 days × 6 km = 6 km/day on average, aim 5.
    const acts = Array.from({ length: 14 }, (_, i) => ({ ...walk(addDays('2026-11-20', -i), 70), distanceM: 6000 }));
    const s = { ...settings, startDate: '2026-11-07', dailyTargetKm: 5 };
    const snap = await refresh(db, sourceOf(acts), s, { now });
    expect(snap.aim).toMatchObject({ km: 5, suggestion: 5.5 });
    expect(snap.aim!.averageKm).toBeCloseTo(6);
    expect(snap.game.newlyUnlocked).toContain('aim_reached');
    const snoozed = await refresh(db, sourceOf(acts), { ...s, aimSnoozedUntil: '2026-11-27' }, { now });
    expect(snoozed.aim?.suggestion).toBeNull();
  });

  describe('weekly plan', () => {
    const MON = '2026-11-23';
    const s = { ...settings, startDate: '2026-11-16' };
    const plan = (longDay: string, briskDay: string) => ({
      week: MON,
      sessions: [
        { id: 'long', kind: 'long_walk' as const, day: longDay, plannedDay: longDay },
        { id: 'brisk', kind: 'brisk_walk' as const, day: briskDay, plannedDay: briskDay },
      ],
    });
    const at = (day: string, hour: number) => {
      const d = startOfDay(day);
      d.setHours(hour);
      return d;
    };

    it('makes the key session the goal on its day', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 5), addDays(MON, 2)));
      const snap = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 9) });
      expect(snap.todayGoal?.kind).toBe('brisk_walk');
      expect(snap.previews[addDays(MON, 5)]?.kind).toBe('long_walk');
    });

    it('heart-health mode turns the brisk walk into gentle Zone 3 intervals, and they count as done', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 5), addDays(MON, 2)));
      const h = { ...s, heartIntervals: true, maxHr: 180 };
      const snap = await refresh(db, sourceOf([]), h, { now: at(addDays(MON, 2), 9) });
      expect(snap.todayGoal).toMatchObject({ kind: 'intervals', level: 0, zone: 3, reps: 3 });
      expect(snap.week.heart.target).toBe(150);
      const w = walk(addDays(MON, 2), 30);
      w.hr = Array.from({ length: 181 }, (_, i) => ({ t: w.start + i * 10_000, bpm: i < 60 ? 100 : 130 }));
      const done = await refresh(db, sourceOf([w]), h, { now: at(addDays(MON, 2), 18) });
      expect(done.todayProgress?.done).toBe(true);
      expect(done.week.heart.moderate).toBe(20);
    });

    it('a missed brisk walk moves to today; picking another goal type moves it on again', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 5), addDays(MON, 2)));
      await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 9) }); // Wednesday: brisk, not done
      const thu = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 3), 9) });
      expect(thu.todayGoal?.kind).toBe('brisk_walk');
      expect(thu.forwarded.map((x) => x.kind)).toEqual(['brisk_walk']);

      // Training for a dated goal: switching moves the session on.
      const withEvent = { ...s, event: { name: 'Hike', km: 15, date: '2027-03-01' } };
      const switched = await refresh(db, sourceOf([]), withEvent, {
        now: at(addDays(MON, 3), 10),
        regenerateToday: true,
        todayKind: 'duration',
      });
      expect(switched.todayGoal?.kind).toBe('duration');
      expect(switched.plan.sessions.find((x) => x.id === 'brisk')?.day).toBe(addDays(MON, 4));
    });

    it('general health, any sport: the key sessions are long cardio (time) and intensity (Zone 3+)', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      const W = '2026-12-07'; // not the month's challenge week
      const wk = (l: string, b: string) => ({ ...plan(l, b), week: W });
      await migrate(db);
      await saveWeekPlan(db, wk(addDays(W, 2), addDays(W, 4)));
      const h = { ...s, anySport: true };
      const wed = await refresh(db, sourceOf([]), h, { now: at(addDays(W, 2), 9) });
      expect(wed.todayGoal?.kind).toBe('duration');
      expect(wed.todayNotes.join(' ')).toContain('Long cardio');
      const again = await refresh(db, sourceOf([]), h, { now: at(addDays(W, 2), 10), regenerateToday: true });
      expect(again.todayGoal).toEqual(wed.todayGoal);
      expect(again.plan.sessions.find((x) => x.id === 'long')?.dropped).toBeFalsy();
      const fri = await refresh(db, sourceOf([]), h, { now: at(addDays(W, 4), 9) });
      expect(fri.todayGoal?.kind).toBe('hr_zone'); // Zone 3+, or Zone 2+ on a light week like this one
      expect(fri.todayNotes.join(' ')).toContain('Intensity');
    });

    it('cardio focus: the plan keeps score in heart minutes, day, week and month', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      const W = '2026-12-07';
      await saveWeekPlan(db, { ...plan(addDays(W, 2), addDays(W, 4)), week: W });
      const h = { ...s, anySport: true };
      const mon = await refresh(db, sourceOf([]), h, { now: at(W, 9) });
      expect(mon.focus).toBe('cardio');
      expect(mon.progress.week.unit).toBe('heart_min');
      expect(mon.week.cardio?.target).toBe(mon.progress.week.target);
      expect(mon.progress.month.unit).toBe('heart_min');
      expect(mon.progress.month.target).toBeGreaterThan(mon.progress.week.target * 3);
      expect(mon.todayNotes.join(' ')).toContain('Every goal type is worth the same today');
      // Picking another type keeps the same heart minutes.
      const t = await refresh(db, sourceOf([]), h, { now: at(W, 10), regenerateToday: true, todayKind: 'heart_minutes' });
      expect(t.todayGoal?.kind).toBe('heart_minutes');
      // Walking focus when "any sport" is off.
      const walk = await refresh(db, sourceOf([]), s, { now: at(W, 11) });
      expect(walk.focus).toBe('walking');
      expect(walk.progress.week.unit).toBe('km');
    });

    it('general health, any sport: the monthly challenge is a time goal too, still the challenge', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 2), addDays(MON, 4))); // the month's challenge week
      const wed = await refresh(db, sourceOf([]), { ...s, anySport: true }, { now: at(addDays(MON, 2), 9) });
      expect(wed.todayGoal?.kind).toBe('duration');
      expect(wed.todayChallenge).toBe(true);
      expect(wed.todayNotes.join(' ')).toContain('Monthly challenge, any sport');
    });

    it('general health: switching the long walk to a ride replaces it, sized as the long walk', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 2), addDays(MON, 4)));
      const before = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 9) });
      expect(before.todayGoal?.kind).toBe('long_walk');
      const longM = (before.todayGoal as { meters: number }).meters;
      const swapped = await refresh(db, sourceOf([]), s, {
        now: at(addDays(MON, 2), 10),
        regenerateToday: true,
        todayKind: 'duration',
      });
      expect(swapped.todayGoal?.kind).toBe('duration');
      // About the long walk's time at the default walking pace (0.72 s/m).
      expect((swapped.todayGoal as { seconds: number }).seconds).toBeGreaterThan(longM * 0.72 * 0.8);
      expect(swapped.todayNotes.join(' ')).toContain('In place of this week’s long walk');
      const long = swapped.plan.sessions.find((x) => x.id === 'long')!;
      expect(long.dropped).toBe(true);
      expect(long.swapped).toBe(addDays(MON, 2));
      // Redone later (the coach, new rules, sleep): still the picked type, still the swap.
      const again = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 12), regenerateToday: true });
      expect(again.todayGoal).toEqual(swapped.todayGoal);
      // Picking another type again on the same day keeps it a swap.
      const ride = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 13), regenerateToday: true, todayKind: 'hr_zone' });
      expect(ride.todayGoal?.kind).toBe('hr_zone');
      expect(ride.todayNotes.join(' ')).toContain('In place of this week’s long walk');
      const later = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 2), 14), regenerateToday: true });
      expect(later.todayGoal?.kind).toBe('hr_zone');
      // Next day: it doesn't come back.
      const thu = await refresh(db, sourceOf([]), s, { now: at(addDays(MON, 3), 9) });
      expect(thu.todayGoal?.kind).not.toBe('long_walk');
      expect(thu.forwarded).toEqual([]);
    });

    it('moving a key session onto today replaces today\'s goal', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan(addDays(MON, 5), addDays(MON, 2)));
      const mon = await refresh(db, sourceOf([]), s, { now: at(MON, 9) });
      expect(mon.todayGoal?.kind).not.toBe('long_walk');
      await saveWeekPlan(db, plan(MON, addDays(MON, 2)));
      const after = await refresh(db, sourceOf([]), s, { now: at(MON, 10), regenerateToday: true });
      expect(after.todayGoal?.kind).toBe('long_walk');
    });

    it('next week\'s plan appears on Sunday evening', async () => {
      const db = fakeDb();
      await migrate(db);
      const sun = addDays(MON, 6);
      expect((await refresh(db, sourceOf([]), s, { now: at(sun, 12) })).nextPlan).toBeNull();
      const evening = await refresh(db, sourceOf([]), s, { now: at(sun, 19) });
      expect(evening.nextPlan?.week).toBe(addDays(MON, 7));
      expect(evening.nextPlan?.sessions.map((x) => x.kind)).toEqual(['long_walk', 'brisk_walk']);
    });
  });

  describe('weekly volume', () => {
    const MON = '2026-11-23';
    const at = (day: string, hour: number) => {
      const d = startOfDay(day);
      d.setHours(hour);
      return d;
    };
    // 4 past weeks of ~24 km (6 walks of 4 km).
    const history = Array.from({ length: 28 }, (_, i) => addDays(MON, -28 + i))
      .filter((_, i) => i % 7 < 6)
      .map((d) => ({ ...walk(d, 48), distanceM: 4000 }));
    const s = { ...settings, startDate: '2026-11-16', restDaysPerWeek: 1 };

    it('plans the week from your typical week and gives each day its share', async () => {
      const db = fakeDb();
      await migrate(db);
      const snap = await refresh(db, sourceOf(history), s, { now: at(MON, 9) });
      expect(snap.week.volume.km).toBe(24);
      expect(snap.week).toMatchObject({ doneKm: 0, leftKm: 21.8, lastWeekKm: 24 }); // a challenge week: 4 km × 1.25 = 5 km, not 30% (7.2)
      expect(snap.todayNotes.join(' ')).toContain('Starts from your typical week: 24 km');
    });

    it('a lighter week you accepted from the coach survives Monday’s recompute', async () => {
      const { applyProposal } = await import('../domain/coach');
      const { loadWeekPlan, saveWeekPlan } = await import('../data/db');
      const sun = addDays(MON, -1);
      const run = async (coach: boolean) => {
        const db = fakeDb();
        await migrate(db);
        const evening = await refresh(db, sourceOf(history), { ...s, startDate: '2026-11-09' }, { now: at(sun, 19) });
        if (coach) {
          const p = { id: 'p1', action: { type: 'scale_week' as const, factor: 0.8 }, reason: '', change: '', status: 'pending' as const };
          await saveWeekPlan(db, applyProposal(evening.nextPlan!, p, sun, false)!.plan);
        }
        const monday = await refresh(db, sourceOf(history), { ...s, startDate: '2026-11-09' }, { now: at(MON, 9) });
        return { km: monday.week.volume.km, saved: await loadWeekPlan(db, MON) };
      };
      const plain = await run(false);
      const coached = await run(true);
      expect(coached.km).toBe(Math.round(plain.km * 0.8 * 2) / 2);
      expect(coached.saved?.coach).toEqual({ factor: 0.8 });
      expect(coached.saved?.volume?.provisional).toBeUndefined();
    });

    it('a big day early in the week makes the next days lighter', async () => {
      const db = fakeDb();
      await migrate(db);
      const db0 = fakeDb();
      await migrate(db0);
      const tueBase = await refresh(db0, sourceOf(history), s, { now: at(addDays(MON, 1), 9) });
      const plannedNote = tueBase.todayNotes[0];
      const withKayakishMonday = [...history, { ...walk(MON, 150), distanceM: 15000 }];
      await refresh(db, sourceOf(withKayakishMonday), s, { now: at(MON, 20) });
      const tue = await refresh(db, sourceOf(withKayakishMonday), s, { now: at(addDays(MON, 1), 9) });
      expect(tue.week.doneKm).toBe(15);
      expect(tue.todayNotes[0]).not.toBe(plannedNote);
      expect(tue.todayNotes.join(' ')).toContain('15 done so far');
    });

    it('the day after a very big day is a recovery day: resting costs no rest day', async () => {
      const db = fakeDb();
      await migrate(db);
      const big = [...history, { ...walk(MON, 170), distanceM: 14000 }];
      const tue = await refresh(db, sourceOf(big), s, { now: at(addDays(MON, 1), 9) });
      expect(tue.todayRecovery).toBe(true);
      expect(tue.todayGoal).toEqual({ kind: 'duration', seconds: 20 * 60 });
      expect(tue.todayNotes[0]).toContain('Recovery day: yesterday you walked 14 km');
      // You rested on Tuesday: it's a rest day, and the week's rest day is still there.
      const wed = await refresh(db, sourceOf(big), s, { now: at(addDays(MON, 2), 9) });
      expect(wed.days.get(addDays(MON, 1))?.status).toBe('rest');
      expect(wed.streak.restLeftThisWeek).toBe(1);
      expect(wed.todayRecovery).toBe(false);
      // Picking a goal type yourself means you want to move: a normal goal.
      const db2 = fakeDb();
      await migrate(db2);
      const chosen = await refresh(db2, sourceOf(big), s, { now: at(addDays(MON, 1), 9), todayKind: 'distance' });
      expect(chosen.todayRecovery).toBe(false);
    });

    it('undo a goal type picked on a key session day, even once done: the session comes back', async () => {
      const db = fakeDb();
      await migrate(db);
      const plain = await refresh(db, sourceOf(history), s, { now: at(MON, 9) });
      const brisk = plain.plan.sessions.find((x) => x.kind === 'brisk_walk')!;
      const day = brisk.day;
      // That day: switched to distance by mistake, and a short walk completed it.
      const acts = [...history, { ...walk(day, 60), id: 'x', distanceM: 7000 }];
      const switched = await refresh(db, sourceOf(acts), s, { now: at(day, 20), regenerateToday: true, todayKind: 'distance' });
      expect(switched.todayGoal?.kind).toBe('distance');
      expect(switched.todayProgress?.done).toBe(true);
      const next = addDays(day, 1);
      const after = await refresh(db, sourceOf(acts), s, { now: at(next, 9) });
      expect(after.days.get(day)?.goal?.kind).toBe('distance');
      const back = await refresh(db, sourceOf(acts), s, { now: at(next, 9), restoreDay: day });
      expect(back.days.get(day)?.goal?.kind).toBe('brisk_walk');
      expect(back.plan.sessions.find((x) => x.id === brisk.id)?.day).toBe(day);
      // Nothing to undo any more, and other days can't be "restored".
      const again = await refresh(db, sourceOf(acts), s, { now: at(next, 9), restoreDay: day });
      expect(again.days.get(day)?.goal?.kind).toBe('brisk_walk');
    });

    it('a day you said isn’t a work day isn’t one, whatever the calendar says; the reasons are shown', async () => {
      const db = fakeDb();
      await migrate(db);
      const calendar = { busyDays: async () => [MON], busyWhy: async () => ({ [MON]: ['Guardia (08:00–20:00)'] }) };
      const snap = await refresh(db, sourceOf(history), s, { now: at(MON, 9), calendar });
      expect(snap.busyDays).toEqual([MON]);
      expect(snap.busyWhy[MON]).toEqual(['Guardia (08:00–20:00)']);
      const db2 = fakeDb();
      await migrate(db2);
      const free = await refresh(db2, sourceOf(history), { ...s, notWorkDays: [MON] }, { now: at(MON, 9), calendar });
      expect(free.busyDays).toEqual([]);
      expect(free.todayNotes.join(' ')).not.toContain('Work day');
    });

    it('work days from the calendar: the long walk moves off them, a regular goal is lighter', async () => {
      const db = fakeDb();
      await migrate(db);
      const plain = await refresh(db, sourceOf(history), s, { now: at(MON, 9) });
      const long = plain.plan.sessions.find((x) => x.kind === 'long_walk')!;
      const db2 = fakeDb();
      await migrate(db2);
      const calendar = { busyDays: async () => [MON, long.day] };
      const snap = await refresh(db2, sourceOf(history), s, { now: at(MON, 9), calendar });
      expect(snap.busyDays).toEqual([MON, long.day]);
      const moved = snap.plan.sessions.find((x) => x.kind === 'long_walk')!;
      expect(moved.day).not.toBe(long.day);
      expect(snap.todayNotes.join(' ')).toContain('Work day');
      const goalKm = (g: typeof snap.todayGoal) => (g && 'meters' in g ? g.meters : g && 'seconds' in g ? g.seconds : 0);
      if (!sessionOnDay(plain, MON)) expect(goalKm(snap.todayGoal)).toBeLessThan(goalKm(plain.todayGoal));
    });

    it('a normal day is not a recovery day', async () => {
      const db = fakeDb();
      await migrate(db);
      const tue = await refresh(db, sourceOf(history), s, { now: at(addDays(MON, 1), 9) });
      expect(tue.todayRecovery).toBe(false);
    });

    it('your period week is the light week', async () => {
      const db = fakeDb();
      await migrate(db);
      // Last period started 27 Oct → next expected around 24 Nov, in the week of the 23rd.
      const snap = await refresh(db, sourceOf(history), { ...s, periodStarts: ['2026-10-27'] }, { now: at(MON, 9) });
      expect(snap.week.volume.light).toBe('period');
      expect(snap.week.volume.km).toBe(18);
      expect(snap.cycle?.next?.start).toBe('2026-11-24');
    });

    it('a multi-day trek this week: each trek day is a long walk of its distance', async () => {
      const db = fakeDb();
      await migrate(db);
      const event = { name: 'Sierra Norte', km: 15, date: addDays(MON, 2), days: 3 };
      const snap = await refresh(db, sourceOf(history), { ...s, event }, { now: at(addDays(MON, 2), 7) });
      expect(snap.plan.sessions.map((x) => x.kind)).toEqual(['trek_day', 'trek_day', 'trek_day']);
      expect(snap.todayGoal).toEqual({ kind: 'long_walk', meters: 15000 });
      expect(snap.week.volume.eventWeek).toBe(true);
    });
  });

  describe('climb', () => {
    const MON = '2026-11-23';
    const at = (day: string, hour: number) => {
      const d = startOfDay(day);
      d.setHours(hour);
      return d;
    };
    const event = { name: 'Sierra Norte', km: 15, date: '2027-07-10', days: 3, ascentM: 900 };
    const s = { ...settings, startDate: '2026-11-16', event };
    const plan = {
      week: MON,
      sessions: [{ id: 'long', kind: 'long_walk' as const, day: MON, plannedDay: MON }],
    };
    const weeks = (up: number | null) =>
      Array.from({ length: 21 }, (_, i) => ({ ...walk(addDays(MON, -21 + i), 60), distanceM: 5000, ascentM: up }));

    it('long walks get a climb target when your walks have elevation', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan);
      const snap = await refresh(db, sourceOf(weeks(50)), s, { now: at(MON, 9) });
      const goal = snap.todayGoal as { kind: string; ascentM?: number };
      expect(goal.kind).toBe('long_walk');
      expect(goal.ascentM).toBeGreaterThan(0);
      expect(snap.week.elevationKnown).toBe(true);
    });

    it('…and none without elevation data, so the goal can still be met', async () => {
      const { saveWeekPlan } = await import('../data/db');
      const db = fakeDb();
      await migrate(db);
      await saveWeekPlan(db, plan);
      const snap = await refresh(db, sourceOf(weeks(null)), s, { now: at(MON, 9) });
      expect((snap.todayGoal as { ascentM?: number }).ascentM).toBeUndefined();
      expect(snap.week.elevationKnown).toBe(false);
    });
  });

  it('uses the day’s total distance from Health Connect, not just recorded workouts', async () => {
    const db = fakeDb();
    await migrate(db);
    const today = '2026-11-21';
    const recorded = [{ ...walk(today, 120), distanceM: 7700 }];
    const daily: Record<string, number> = { [today]: 13970 };
    for (let i = 1; i <= 13; i++) daily[addDays(today, -i)] = 12000;
    const source = { ...sourceOf(recorded), getDailyDistance: async () => daily };
    const snap = await refresh(db, source, { ...settings, startDate: '2026-11-16', dailyTargetKm: 4.3 }, {
      now: new Date(2026, 10, 21, 16, 0),
    });
    expect(snap.aim?.averageKm).toBeCloseTo((13.97 + 13 * 12) / 14, 1);
    expect(snap.week.doneKm).toBeGreaterThan(60);
  });

  it('strength twice a week is the day’s goal itself: walking doesn’t complete it, a tick does', async () => {
    const db = fakeDb();
    await migrate(db);
    const s = { ...settings, strengthInGoal: true };
    const acts = Array.from({ length: 26 }, (_, i) => walk(addDays('2026-11-02', i), 90));
    const now = new Date(2026, 10, 27, 20, 0); // Friday
    const snap = await refresh(db, sourceOf(acts), s, { now });
    const week = await loadGoals(db, '2026-11-23', '2026-11-27');
    const first = week.find((g) => g.goal?.kind === 'strength');
    expect(first).toBeDefined();
    expect(first!.date >= '2026-11-24').toBe(true); // from Tuesday
    expect(first!.meta?.strength).toBeDefined(); // the watch routine and the tick use it
    expect(first!.meta!.notes[0]).toContain('Strength day');
    expect(snap.days.get(first!.date)?.done).toBe(false); // walked 90 min, no strength
    await setExtra(db, first!.date, 'strength', true);
    const after = await refresh(db, sourceOf(acts), s, { now });
    expect(after.days.get(first!.date)?.done).toBe(true);
    expect(after.strength.thisWeek).toContain(first!.date);
    // Never on a key session day.
    const plan = after.plan;
    for (const g of week.filter((g) => g.goal?.kind === 'strength')) expect(plan.sessions.some((x) => x.day === g.date && !x.dropped)).toBe(false);

    // Strength off in Settings: today's goal isn't strength anymore.
    const off = await refresh(db, sourceOf(acts), { ...s, strengthInGoal: false }, { now, regenerateToday: true });
    expect(off.todayGoal?.kind).not.toBe('strength');
    expect(off.strength.target).toBeNull();
  });

  it('an undone strength day stays on for the next days, and cardio doesn’t complete it', async () => {
    const db = fakeDb();
    await migrate(db);
    const s = { ...settings, strengthInGoal: true };
    const acts = Array.from({ length: 26 }, (_, i) => walk(addDays('2026-11-02', i), i === 25 ? 200 : 90));
    const snap = await refresh(db, sourceOf(acts), s, { now: new Date(2026, 10, 27, 20, 0) });
    const fri = (await loadGoals(db, '2026-11-27', '2026-11-27'))[0];
    expect(fri.goal?.kind === 'strength' || !!fri.meta?.strength).toBe(true);
    expect(snap.days.get('2026-11-27')?.done).toBe(false); // 16 km, but today is strength
    expect(snap.strength.thisWeek).toEqual([]);
  });

});
