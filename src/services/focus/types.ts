import type { KeySession, WeekPlan } from '../../domain/plan';
import type { ScoreProgress, ScoreUnit } from '../../domain/units';
import type { Readiness } from '../../domain/readiness';
import type { StreakState } from '../../domain/streak';
import type { Activity, DailyGoal, DateKey, DayResult, GoalSpec, RegularKind, Settings } from '../../domain/types';

/**
 * The plan's focus, one strategy each (sync.ts picks one and asks it for every
 * day's goal and for the week's and month's progress):
 * - walking: training for a walk or trek on a date (km a week, long and brisk walks);
 * - cardio: general health (heart minutes a week, any sport).
 */
export type FocusId = 'walking' | 'cardio';

export function focusIdFor(settings: Pick<Settings, 'event' | 'anySport'>): FocusId {
  return !settings.event && settings.anySport ? 'cardio' : 'walking';
}

/** What every strategy can use from the sync (data and shared helpers). */
export type FocusDeps = {
  settings: Settings;
  activities: Activity[];
  today: DateKey;
  busy: DateKey[];
  feelings: Map<DateKey, number>;
  /** A rest day agreed with the coach today. */
  coachRest: { reason: string } | null;
  doneOn: (d: DateKey) => boolean;
  /** This plan's week holds the month's challenge. */
  isChallengeWeek: (p: WeekPlan) => boolean;
  /** The day of the last challenge before `monday`, if any. */
  prevChallengeDay: (monday: DateKey) => DateKey | null;
};

export type DayInput = {
  date: DateKey;
  plan: WeekPlan;
  key: KeySession | undefined;
  /** The goal type you (or the coach) picked for today. */
  kind?: RegularKind;
  history: DayResult[];
  statuses: StreakState['statuses'];
  readiness?: Readiness;
  /** Rest days left this week before `date`. */
  restLeft: number;
  /** Days ahead this week that won't have cardio (strength days). */
  otherDaysLeft: number;
};

/** A week's progress in the focus's own unit. */
export type WeekProgress = ScoreProgress;

export interface FocusStrategy {
  readonly id: FocusId;
  /** The unit this focus keeps score in (km, heart minutes…): days, weeks and months all add up in it. */
  readonly unit: ScoreUnit;
  /** Anything the focus stores on a week's plan, recomputed with the week's km. */
  planWeek(monday: DateKey, prev: WeekPlan | null, provisional: boolean, coachFactor?: number): Partial<WeekPlan>;
  /** Whether a stored plan lacks (or has stale) focus data. */
  needsRecompute(p: WeekPlan): boolean;
  dayGoal(i: DayInput): DailyGoal;
  /** A future key session's goal, roughly (the Week tab's "about"). */
  previewKey(x: KeySession, p: WeekPlan, history: DayResult[]): GoalSpec | null;
  week(p: WeekPlan, upTo: DateKey): WeekProgress;
}
