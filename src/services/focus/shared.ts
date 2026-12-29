import { PLAN_VERSION } from '../../domain/generator';
import { intervalsGoal, LEVELS, nextLevel, SESSIONS_PER_LEVEL } from '../../domain/intervals';
import type { DailyGoal, DateKey, DayResult } from '../../domain/types';

/** A day's notes when you and the coach changed it today. */
export function coachTodayNotes(c: { factor: number; reason: string }): string[] {
  return [
    c.factor < 1
      ? `Lighter today (${Math.round(c.factor * 100)}% of the share), agreed with the coach: ${c.reason}`
      : `Easy day (zone 2), agreed with the coach: ${c.reason}`,
  ];
}

/** Heart-health intervals (both focuses): the next step of the gradual progression. */
export function intervalsDay(date: DateKey, history: DayResult[], weekNotes: string[]): DailyGoal {
  const past = history.flatMap((h) => (h.goal?.kind === 'intervals' ? [{ date: h.date, level: h.goal.level, done: h.done }] : []));
  const level = nextLevel(past, date);
  const doneHere = past.filter((x) => x.level === level && x.done).length;
  return {
    date,
    goal: intervalsGoal(level),
    planVersion: PLAN_VERSION,
    meta: {
      base: level,
      notes: [
        `💓 Heart-health intervals, step ${level + 1} of ${LEVELS.length}: ${doneHere ? `${doneHere} of ${SESSIONS_PER_LEVEL} done at this step` : `${SESSIONS_PER_LEVEL} sessions at this step, then a small step up`}.`,
        ...weekNotes,
      ],
    },
  };
}
