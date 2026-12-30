import { addDays, daysBetween, mondayOf, toDateKey } from './dates';
import { secondsAtOrAbove, WHO_WEEKLY_MIN } from './intervals';
import type { Activity, DateKey, GoalSpec, Settings } from './types';
import type { LightReason } from './volume';

/**
 * The cardiovascular rules engine (general-health mode: no dated goal, "any
 * sport" on). One currency for every level: **heart minutes**, the WHO way:
 * minutes in Zone 2–3 count 1, minutes in Zone 4–5 count 2.
 *
 *   month  = the weeks' targets added up (by the days of each week in the month)
 *   week   = a target that grows gently toward 150 (WHO), lighter every 4th week
 *            or with your period
 *   day    = a share of what's left of the week; the goal *type* changes for
 *            variety (heart minutes, time, Zone 2+, distance walking or riding)
 *            but every target is that share converted with your own numbers.
 *
 * Pure: no React Native imports.
 */

export const HEART_TARGET = WHO_WEEKLY_MIN;
/** The WHO's upper end (150–300 a week; more brings additional benefits): past 150 the plan keeps going, slower. */
export const HEART_TOP = 300;
/** Past 150, at most +5% a week. */
const TOP_GROWTH = 1.05;
/** Never plan a week under this. */
const FLOOR = 60;
const MAX_GROWTH = 1.1;
const LIGHT = 0.75;
/** Last week under this share of its target: ease off 10%; under the next: hold. */
const EASE_BELOW = 0.6;
const KEEP_GROWING = 0.85;
const HARD_RPE = 9;
/** The week's two key sessions, as shares of the week. */
export const LONG_SHARE = 0.3;
export const INTENSITY_SHARE = 0.2;
/** The monthly challenge: a step over your usual longest session, growing gently. */
const CHALLENGE_STEP = 1.25;
const CHALLENGE_GROWTH = 1.1;
/** A regular day's share stays between these multiples of the planned share. */
const DAY_MIN = 0.5;
const DAY_MAX = 1.5;
/** Workouts without heart rate: this share of their time counts (moderate). */
export const NO_HR_SHARE = 0.5;
/** Heart minutes per workout minute when we can't tell yet. */
export const DEFAULT_RATIO = 0.8;

/** Workouts that don't raise your heart rate for long: no heart minutes without heart-rate data. */
const NOT_CARDIO = new Set([
  'strength training', 'weightlifting', 'calisthenics', 'pilates', 'yoga', 'stretching',
  'guided breathing', 'meditation',
]);

export type Heart = { moderate: number; vigorous: number; total: number };

/** One workout's heart minutes (estimated from its time when it has no heart rate). */
export function activityHeart(a: Activity, maxHr: number): Heart & { estimated: boolean } {
  if (a.synthetic) return { moderate: 0, vigorous: 0, total: 0, estimated: false };
  if (a.hr.length >= 2) {
    const z2 = secondsAtOrAbove(a.hr, 2, maxHr) / 60;
    const z4 = secondsAtOrAbove(a.hr, 4, maxHr) / 60;
    return { moderate: z2 - z4, vigorous: z4, total: z2 + z4, estimated: false };
  }
  if (a.label && NOT_CARDIO.has(a.label)) return { moderate: 0, vigorous: 0, total: 0, estimated: false };
  const m = (a.durationS / 60) * NO_HR_SHARE;
  return { moderate: m, vigorous: 0, total: m, estimated: true };
}

/** Heart minutes from `from` to `to` (inclusive days). */
export function heartBetween(activities: Activity[], from: DateKey, to: DateKey, maxHr: number): Heart {
  let moderate = 0;
  let vigorous = 0;
  for (const a of activities) {
    const d = toDateKey(a.start);
    if (d < from || d > to) continue;
    const h = activityHeart(a, maxHr);
    moderate += h.moderate;
    vigorous += h.vigorous;
  }
  return { moderate, vigorous, total: moderate + 2 * vigorous };
}

export const dayHeart = (activities: Activity[], date: DateKey, maxHr: number) =>
  heartBetween(activities, date, date, maxHr).total;

export const weekHeart = (activities: Activity[], monday: DateKey, maxHr: number, upTo?: DateKey) =>
  heartBetween(activities, monday, upTo ?? addDays(monday, 6), maxHr).total;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Weeks before `monday` that have any workout, newest first (up to `n`, looking back 8). */
function weeksWithData(activities: Activity[], monday: DateKey, n: number): DateKey[] {
  const out: DateKey[] = [];
  for (let w = 1; w <= 8 && out.length < n; w++) {
    const m = addDays(monday, -7 * w);
    if (activities.some((a) => !a.synthetic && mondayOf(toDateKey(a.start)) === m)) out.push(m);
  }
  return out;
}

/** Your typical week in heart minutes: median of the last 4 weeks with workouts (needs 2). */
export function typicalWeekHeart(activities: Activity[], monday: DateKey, maxHr: number): number | null {
  const weeks = weeksWithData(activities, monday, 4);
  if (weeks.length < 2) return null;
  return median(weeks.map((m) => weekHeart(activities, m, maxHr)));
}

/** Average of your last 2 weeks with workouts (the plan never stays below what you do). */
export function recentWeekHeart(activities: Activity[], monday: DateKey, maxHr: number): number | null {
  const weeks = weeksWithData(activities, monday, 2);
  if (!weeks.length) return null;
  return weeks.reduce((t, m) => t + weekHeart(activities, m, maxHr), 0) / weeks.length;
}

/** Your usual longest session: median over the last 4 weeks of each week's biggest workout, in heart minutes. */
export function usualLongHeart(activities: Activity[], monday: DateKey, maxHr: number): number | null {
  const weeks = weeksWithData(activities, monday, 4);
  if (!weeks.length) return null;
  const best = weeks.map((m) =>
    Math.max(
      0,
      ...activities
        .filter((a) => mondayOf(toDateKey(a.start)) === m)
        .map((a) => activityHeart(a, maxHr).total),
    ),
  );
  return median(best);
}

/** Heart minutes per minute of workout, from your last 4 weeks (workouts of 10+ min). */
export function heartRatio(activities: Activity[], before: DateKey, maxHr: number): number {
  const from = addDays(before, -28);
  const rs = activities
    .filter((a) => {
      const d = toDateKey(a.start);
      return d >= from && d < before && !a.synthetic && a.durationS >= 600 && a.hr.length >= 2;
    })
    .map((a) => activityHeart(a, maxHr).total / (a.durationS / 60))
    .filter((r) => r > 0);
  if (rs.length < 3) return DEFAULT_RATIO;
  return Math.min(1.5, Math.max(0.3, median(rs)));
}

export type CardioWeek = {
  /** Progression level (before light-week tweaks), heart minutes. */
  base: number;
  /** This week's target, heart minutes. */
  target: number;
  light: LightReason;
  /** Where the plan is heading. */
  destination: number;
  notes: string[];
  provisional?: boolean;
  v?: number;
};

export function planCardioWeek(i: {
  monday: DateKey;
  settings: Pick<Settings, 'startDate'>;
  /** Typical week (heart minutes), for a plan with no week before it. */
  start: number;
  prev: { week: CardioWeek; actual: number } | null;
  /** true / false when your cycle is known, null otherwise. */
  periodWeek: boolean | null;
  lastWeekHardest: number | null;
  recent: number | null;
  /** Accepted from the coach's Sunday review. */
  coachFactor?: number;
}): CardioWeek {
  const notes: string[] = [];
  // First the WHO's 150 (+10% a week at most); from there on, gently (+5%) toward its upper end, 300.
  const startBase = Math.max(FLOOR, i.prev ? i.prev.week.base : i.start);
  const destination = startBase >= HEART_TARGET ? HEART_TOP : HEART_TARGET;
  const growth = startBase >= HEART_TARGET ? TOP_GROWTH : MAX_GROWTH;
  let light: LightReason = null;
  if (i.periodWeek === true) light = 'period';
  else if (i.periodWeek === null && Math.floor(daysBetween(mondayOf(i.settings.startDate), i.monday) / 7) % 4 === 3) light = 'every4';

  let base = startBase;
  if (!i.prev) notes.push(`Starts from your typical week: ${Math.round(i.start)} heart minutes.`);
  if (i.recent != null && i.recent > base && base < destination) {
    base = Math.min(destination, i.recent);
    notes.push(`Catching up with what you actually do: ${Math.round(i.recent)} heart minutes a week lately.`);
  }
  if (i.prev && !light && base < destination) {
    const prevEasy = !!i.prev.week.light;
    const done = i.prev.week.target > 0 ? i.prev.actual / i.prev.week.target : 1;
    if (!prevEasy && done < EASE_BELOW) {
      base *= 0.9;
      notes.push(`Last week: ${Math.round(i.prev.actual)} of ${Math.round(i.prev.week.target)} heart minutes. Easing off 10%.`);
    } else if (!prevEasy && done < KEEP_GROWING) {
      notes.push(`Last week: ${Math.round(i.prev.actual)} of ${Math.round(i.prev.week.target)} heart minutes. Holding steady.`);
    } else if (i.lastWeekHardest != null && i.lastWeekHardest >= HARD_RPE) {
      notes.push(`A session last week felt ${i.lastWeekHardest}/10: holding steady before the next step.`);
    } else {
      base = Math.min(destination, base * growth);
      notes.push(
        destination === HEART_TARGET
          ? `Up to ${Math.round(base)} heart minutes, toward the WHO’s ${destination} a week (at most +10% a week).`
          : `Up to ${Math.round(base)} heart minutes: past the WHO’s 150, gently (+5% a week at most) toward its upper end, 300.`,
      );
    }
  }
  base = Math.max(FLOOR, base);
  if (base >= HEART_TOP) notes.push(`You’re at ${HEART_TOP} heart minutes a week, the WHO’s upper end: the plan holds there.`);
  else if (base >= HEART_TARGET && !i.prev) notes.push(`Already past the WHO’s 150: from here, at most +5% a week toward 300.`);

  let target = base;
  if (light === 'period') {
    target = base * LIGHT;
    notes.push('Light week: your period is due. 25% less, and gentler intensity.');
  } else if (light === 'every4') {
    target = base * LIGHT;
    notes.push('Light week (every 4th): 25% less, to recover.');
  }
  if (i.coachFactor && i.coachFactor !== 1) {
    target *= i.coachFactor;
    const pct = Math.round((i.coachFactor - 1) * 100);
    notes.push(`Coach: ${pct > 0 ? '+' : ''}${pct}% this week (from your Sunday review).`);
  }
  return { base: Math.round(base), target: Math.round(target / 5) * 5, light, destination, notes };
}

/** The week split: key sessions' heart minutes and a regular training day's. */
export function cardioSplit(
  target: number,
  restDaysPerWeek: number,
  sessions: { long: boolean; intensity: boolean },
  challengeHeart?: number | null,
): { long: number; intensity: number; regular: number; regularDays: number } {
  const long = sessions.long ? (challengeHeart ?? target * LONG_SHARE) : 0;
  const intensity = sessions.intensity ? target * INTENSITY_SHARE : 0;
  const keyDays = (sessions.long ? 1 : 0) + (sessions.intensity ? 1 : 0);
  const regularDays = Math.max(1, 7 - restDaysPerWeek - keyDays);
  // The challenge's extra isn't taken from the other days.
  const keyForSplit = (sessions.long ? target * LONG_SHARE : 0) + intensity;
  const regular = Math.max(0, target - keyForSplit) / regularDays;
  return { long: Math.round(long), intensity: Math.round(intensity), regular: Math.round(regular), regularDays };
}

/** The challenge: 1.25 × your usual longest session, at most 1.1 × the last challenge, never under the weekly long session. */
export function challengeHeart(usualLong: number | null, prevChallenge: number | null, weeklyLong: number): number {
  let c = Math.max(weeklyLong, (usualLong ?? weeklyLong) * CHALLENGE_STEP);
  if (prevChallenge != null && prevChallenge > 0) c = Math.min(c, Math.max(weeklyLong, prevChallenge * CHALLENGE_GROWTH));
  return Math.round(c);
}

/** What's left of the week over the regular days left (bounded around the planned share). */
export function rebalancedDayHeart(i: {
  planned: number;
  target: number;
  done: number;
  keyLeft: number;
  daysLeft: number;
  keyDaysLeft: number;
  restLeft: number;
}): number {
  const slots = Math.max(1, i.daysLeft - i.keyDaysLeft - i.restLeft);
  const raw = (i.target - i.done - i.keyLeft) / slots;
  return Math.round(Math.min(i.planned * DAY_MAX, Math.max(i.planned * DAY_MIN, raw)));
}

/** A big day: tomorrow is a recovery day. */
export const isBigHeartDay = (heart: number, regular: number) => heart >= Math.max(60, regular * 1.75);

/** Day goal types in turn, for variety (same heart minutes, different ways to get them). */
export type CardioKind = 'heart_minutes' | 'duration' | 'hr_zone' | 'distance';
export function cardioKindFor(date: DateKey, hasHr: boolean): CardioKind {
  const kinds: CardioKind[] = hasHr ? ['heart_minutes', 'duration', 'hr_zone', 'distance'] : ['duration', 'distance'];
  const n = Math.floor(new Date(date + 'T12:00:00').getTime() / 86_400_000);
  return kinds[((n % kinds.length) + kinds.length) % kinds.length];
}

/**
 * A goal of `kind` worth `heart` heart minutes for you: time at your usual
 * heart minutes per minute, Zone 2+ minutes 1:1, distance as that time
 * walking at your pace (a ride counts at 1/rideFactor, so it's ridden farther).
 */
export function sizeCardioGoal(kind: CardioKind, heart: number, ratio: number, paceSPerM: number): GoalSpec {
  const minutes = heart / ratio;
  switch (kind) {
    case 'heart_minutes':
      return { kind: 'heart_minutes', minutes: Math.max(5, Math.round(heart)) };
    case 'duration':
      return { kind: 'duration', seconds: Math.max(10, Math.round(minutes)) * 60 };
    case 'hr_zone':
      return { kind: 'hr_zone', zone: 2, seconds: Math.max(5, Math.round(heart)) * 60 };
    case 'distance':
      return {
        kind: 'distance',
        meters: Math.max(1000, Math.round((minutes * 60) / paceSPerM / 100) * 100),
        suggestedSport: 'walk',
      };
  }
}

/** A goal's worth in heart minutes, for you (the inverse of sizeCardioGoal). */
export function heartWorth(goal: GoalSpec, ratio: number, paceSPerM: number): number | null {
  switch (goal.kind) {
    case 'heart_minutes':
      return goal.minutes;
    case 'duration':
      return (goal.seconds / 60) * ratio;
    case 'hr_zone':
      return goal.seconds / 60;
    case 'distance':
      return ((goal.meters * paceSPerM) / 60) * ratio;
    default:
      return null;
  }
}

/** This month's heart-minute target: each day counts 1/7 of its week's target. */
export function monthHeartTarget(month: string, weekTarget: (monday: DateKey) => number): number {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  let t = 0;
  for (let d = 1; d <= days; d++) {
    const date = `${month}-${String(d).padStart(2, '0')}`;
    t += weekTarget(mondayOf(date)) / 7;
  }
  return Math.round(t / 10) * 10;
}
