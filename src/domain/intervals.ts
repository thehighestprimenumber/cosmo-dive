import { addDays, daysBetween } from './dates';
import type { Activity, DateKey, GoalSpec, HrSample } from './types';
import { zoneOf } from './zones';

/**
 * Heart-health intervals: once a week the brisk walk becomes intervals that
 * build very gradually from Zone 3 to Zone 4 (ending at the "4×4"): one
 * small step after every 2 sessions done.
 * Each session: 10 min easy, the reps with easy walking between, 5 min easy.
 */
export type IntervalsSpec = Extract<GoalSpec, { kind: 'intervals' }>;

export const LEVELS: Omit<IntervalsSpec, 'kind' | 'level'>[] = [
  // Zone 3, very gently: longer and more reps, a little at a time.
  { zone: 3, reps: 3, workS: 120, restS: 180 },
  { zone: 3, reps: 4, workS: 120, restS: 180 },
  { zone: 3, reps: 3, workS: 180, restS: 180 },
  { zone: 3, reps: 4, workS: 180, restS: 180 },
  { zone: 3, reps: 5, workS: 180, restS: 180 },
  { zone: 3, reps: 3, workS: 300, restS: 180 },
  { zone: 3, reps: 4, workS: 300, restS: 180 },
  { zone: 3, reps: 3, workS: 360, restS: 180 },
  { zone: 3, reps: 2, workS: 480, restS: 240 },
  { zone: 3, reps: 2, workS: 600, restS: 240 },
  // Then Zone 4, starting with short bursts.
  { zone: 4, reps: 4, workS: 60, restS: 120 },
  { zone: 4, reps: 6, workS: 60, restS: 120 },
  { zone: 4, reps: 8, workS: 60, restS: 120 },
  { zone: 4, reps: 5, workS: 90, restS: 120 },
  { zone: 4, reps: 4, workS: 120, restS: 120 },
  { zone: 4, reps: 4, workS: 180, restS: 180 },
  { zone: 4, reps: 4, workS: 240, restS: 180 },
];
/** Sessions done at a level before moving up one. */
export const SESSIONS_PER_LEVEL = 2;
export const WARMUP_S = 600;
export const COOLDOWN_S = 300;
/** Heart rate lags: 75% of the hard time at the zone or above completes it. */
export const DONE_SHARE = 0.75;
/** After this long without a session, one step back. */
const BREAK_DAYS = 21;

export function intervalsGoal(level: number): IntervalsSpec {
  const l = Math.max(0, Math.min(LEVELS.length - 1, level));
  return { kind: 'intervals', level: l, ...LEVELS[l] };
}

/** Total minutes of a session, warm-up and cool-down included. */
export function sessionSeconds(g: Pick<IntervalsSpec, 'reps' | 'workS' | 'restS'>): number {
  return WARMUP_S + g.reps * g.workS + (g.reps - 1) * g.restS + COOLDOWN_S;
}

export function intervalsTarget(g: IntervalsSpec): number {
  return Math.round(g.reps * g.workS * DONE_SHARE);
}

/** Seconds at `zone` or above (sparse samples don't count as continuous effort). */
export function secondsAtOrAbove(samples: HrSample[], zone: number, maxHr: number): number {
  if (samples.length < 2) return 0;
  const s = [...samples].sort((a, b) => a.t - b.t);
  let ms = 0;
  for (let i = 0; i < s.length - 1; i++) {
    const dt = Math.min(s[i + 1].t - s[i].t, 60_000);
    if (dt > 0 && zoneOf(s[i].bpm, maxHr) >= zone) ms += dt;
  }
  return ms / 1000;
}

/**
 * The next session's level, very gradual: up one step after 2 sessions done
 * at a level; a missed one doesn't count (nor go back); one step back after
 * 3 weeks without a session.
 */
export function nextLevel(past: { date: DateKey; level: number; done: boolean }[], date: DateKey): number {
  const before = [...past].filter((p) => p.date < date).sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = before[before.length - 1];
  if (!last) return 0;
  let level = last.level;
  const doneHere = before.filter((p) => p.level === level && p.done).length;
  if (doneHere >= SESSIONS_PER_LEVEL) level += 1;
  if (daysBetween(last.date, date) > BREAK_DAYS) level -= 1;
  return Math.max(0, Math.min(LEVELS.length - 1, level));
}

/**
 * Heart minutes this week, the WHO way: minutes in Zone 2–3 (moderate) plus
 * twice the minutes in Zone 4–5 (vigorous), from your workouts' heart rate.
 */
export const WHO_WEEKLY_MIN = 150;

export function heartMinutes(activities: Activity[], monday: DateKey, maxHr: number): { moderate: number; vigorous: number; total: number } {
  const from = new Date(monday + 'T00:00:00').getTime();
  const to = new Date(addDays(monday, 7) + 'T00:00:00').getTime();
  let mod = 0;
  let vig = 0;
  for (const a of activities) {
    if (a.start < from || a.start >= to || a.synthetic) continue;
    const z2 = secondsAtOrAbove(a.hr, 2, maxHr);
    const z4 = secondsAtOrAbove(a.hr, 4, maxHr);
    mod += z2 - z4;
    vig += z4;
  }
  const moderate = Math.round(mod / 60);
  const vigorous = Math.round(vig / 60);
  return { moderate, vigorous, total: moderate + 2 * vigorous };
}
