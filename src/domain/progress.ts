import { isStrengthWorkout } from './strength';
import { activityHeart } from './cardio';
import { intervalsTarget, secondsAtOrAbove } from './intervals';
import { toDateKey } from './dates';
import type { Activity, DateKey, GoalSpec, Progress, Settings } from './types';

/** Distance in walk-equivalent metres: rides count 1/rideFactor; dance and other moving workouts their time at your walking pace. */
export function walkEquivalentMeters(a: Activity, rideFactor: number): number {
  if (a.sport === 'other') return a.equivalentM ?? 0;
  if (a.distanceM == null) return 0;
  return a.sport === 'walk' ? a.distanceM : a.distanceM / rideFactor;
}

export function goalTarget(goal: GoalSpec): number {
  switch (goal.kind) {
    case 'distance':
    case 'long_walk':
    case 'brisk_walk':
      return goal.meters;
    case 'duration':
    case 'hr_zone':
      return goal.seconds;
    case 'heart_minutes':
      return goal.minutes;
    case 'intervals':
      return intervalsTarget(goal);
    case 'strength':
      return goal.minutes * 60;
  }
}

/** How much of the goal's unit the given activities add up to. Any walk or ride counts. */
export function measure(
  goal: GoalSpec,
  activities: Activity[],
  settings: Pick<Settings, 'rideFactor' | 'maxHr'>,
): number {
  switch (goal.kind) {
    case 'distance':
      return activities.reduce((s, a) => s + walkEquivalentMeters(a, settings.rideFactor), 0);
    case 'duration':
      return activities.reduce((s, a) => s + a.durationS, 0);
    case 'hr_zone':
      return activities.reduce((s, a) => s + secondsAtOrAbove(a.hr, goal.zone, settings.maxHr), 0);
    case 'heart_minutes':
      return activities.reduce((s, a) => s + activityHeart(a, settings.maxHr).total, 0);
    case 'long_walk':
      // One outing, not several added up (with a climb target, that same outing's climb).
      return bestLongWalk(goal, activities).value;
    case 'brisk_walk':
      return briskMeters(activities, goal.paceSPerKm);
    case 'intervals':
      // Time at the zone or above, in any workout (a walk with hills, dance…).
      return activities.reduce((s, a) => s + secondsAtOrAbove(a.hr, goal.zone, settings.maxHr), 0);
    case 'strength':
      // Strength workouts recorded (a tick on Today or the watch counts too: see the sync).
      return activities.filter(isStrengthWorkout).reduce((s, a) => s + a.durationS, 0);
  }
}

export function progressOf(
  goal: GoalSpec,
  activities: Activity[],
  settings: Pick<Settings, 'rideFactor' | 'maxHr'>,
): Progress {
  const value = measure(goal, activities, settings);
  const target = goalTarget(goal);
  const p: Progress = { value, target, fraction: Math.min(1, value / target), done: value >= target };
  if (goal.kind === 'long_walk' && goal.ascentM) {
    p.ascent = { value: bestLongWalk(goal, activities).ascent, target: goal.ascentM };
  }
  return p;
}

/**
 * Sessions this close together are one outing. Samsung Health can hand a
 * single long walk to Health Connect in several parts (a 13 km walk arrived
 * as 3.4 + 1.7 + 0.5 + 7.7 km with 19–24 min gaps); a meal or rest stop on a
 * trek doesn't end the walk either.
 */
export const OUTING_GAP_MS = 30 * 60_000;

/** A walk's average speed while moving, in seconds per km (pauses left out when known). */
export function movingPace(a: Activity): number | null {
  if (!a.distanceM) return null;
  return (a.movingS ?? a.durationS) / (a.distanceM / 1000);
}

/**
 * Brisk walk metres: walks of 1 km+ whose moving speed reaches the target.
 * Samsung can split one walk into parts: if a whole outing (parts up to 30
 * minutes apart) is fast enough, all of it counts, short parts included.
 */
export function briskMeters(activities: Activity[], paceSPerKm: number): number {
  const walks = activities.filter((a) => a.sport === 'walk' && !a.synthetic && (a.distanceM ?? 0) > 0).sort((a, b) => a.start - b.start);
  const groups: Activity[][] = [];
  for (const w of walks) {
    const g = groups[groups.length - 1];
    if (g && w.start - Math.max(...g.map((x) => x.end)) <= OUTING_GAP_MS) g.push(w);
    else groups.push([w]);
  }
  let total = 0;
  for (const g of groups) {
    const parts = g.filter((a) => a.distanceM! >= 1000 && movingPace(a)! <= paceSPerKm).reduce((s, a) => s + a.distanceM!, 0);
    const m = g.reduce((s, a) => s + a.distanceM!, 0);
    const t = g.reduce((s, a) => s + (a.movingS ?? a.durationS), 0);
    const whole = m >= 1000 && t / (m / 1000) <= paceSPerKm ? m : 0;
    total += Math.max(parts, whole);
  }
  return total;
}

/** Recorded walks grouped into outings: consecutive walks with breaks of up to 30 minutes. */
export function outings(activities: Activity[]): { distanceM: number; ascentM: number; start: number; end: number }[] {
  const walks = activities.filter((a) => a.sport === 'walk' && !a.synthetic).sort((a, b) => a.start - b.start);
  const out: { distanceM: number; ascentM: number; start: number; end: number }[] = [];
  for (const w of walks) {
    const last = out[out.length - 1];
    if (last && w.start - last.end <= OUTING_GAP_MS) {
      last.distanceM += w.distanceM ?? 0;
      last.ascentM += w.ascentM ?? 0;
      last.end = Math.max(last.end, w.end);
    } else {
      out.push({ distanceM: w.distanceM ?? 0, ascentM: w.ascentM ?? 0, start: w.start, end: w.end });
    }
  }
  return out;
}

/**
 * The walk that gets furthest toward a long walk goal. With a climb target,
 * an outing counts as far as its weaker side: 12 km with half the climb is
 * half done. `value` is in metres of the goal's distance.
 */
function bestLongWalk(
  goal: Extract<GoalSpec, { kind: 'long_walk' }>,
  activities: Activity[],
): { value: number; ascent: number } {
  let best = { value: 0, ascent: 0 };
  for (const o of outings(activities)) {
    const d = o.distanceM;
    const up = o.ascentM;
    const value = goal.ascentM ? Math.min(d, (up / goal.ascentM) * goal.meters) : d;
    if (value > best.value) best = { value, ascent: up };
  }
  return best;
}

export function activitiesOn(date: DateKey, activities: Activity[]): Activity[] {
  return activities.filter((a) => toDateKey(a.start) === date);
}

/**
 * Health Connect can hold the same workout twice (e.g. Samsung Health and
 * another app both wrote it). Drop any activity that mostly overlaps a
 * longer one.
 */
export function dedupeActivities(activities: Activity[]): Activity[] {
  const sorted = [...activities].sort((a, b) => b.end - b.start - (a.end - a.start));
  const kept: Activity[] = [];
  for (const a of sorted) {
    const len = a.end - a.start;
    const dup = kept.some((k) => {
      const overlap = Math.min(a.end, k.end) - Math.max(a.start, k.start);
      return overlap > 0.5 * len;
    });
    if (!dup) kept.push(a);
  }
  return kept.sort((a, b) => a.start - b.start);
}

/** Workouts that don't move you along: they count for time goals, not as km. */
const NOT_KM = new Set([
  'strength training', 'weightlifting', 'calisthenics', 'pilates', 'yoga', 'stretching',
  'guided breathing', 'meditation', 'boot camp', 'high intensity interval training',
]);

/**
 * Dance classes, kayaking, swimming…: workouts without distance that still
 * move you count their time as walking km at your pace (seconds per metre).
 */
export function withMovementKm(activities: Activity[], paceSPerM: number): Activity[] {
  return activities.map((a) =>
    a.sport === 'other' && !(a.label && NOT_KM.has(a.label)) && a.durationS > 0
      ? { ...a, equivalentM: Math.round(a.durationS / paceSPerM) }
      : a,
  );
}
