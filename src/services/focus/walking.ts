import { isAerobicPhase } from '../../domain/aerobic';
import { addDays, daysBetween } from '../../domain/dates';
import { generateGoal } from '../../domain/generator';
import type { KeySession, WeekPlan } from '../../domain/plan';
import { coachRestNotes, recoveryAfter } from '../../domain/recovery';
import { generateKeySession } from '../../domain/sessions';
import { rebalancedDayKm, weekKm, type weekSplit } from '../../domain/volume';
import { UNITS } from '../../domain/units';
import { coachTodayNotes, intervalsDay } from './shared';
import type { DayInput, FocusDeps, FocusStrategy, WeekProgress } from './types';

type Split = ReturnType<typeof weekSplit>;

/** Walking helpers that live in the sync (they're used outside the day goals too). */
export type WalkingDeps = FocusDeps & {
  splitOf: (p: WeekPlan) => Split;
  keyKm: (x: KeySession, split: Split) => number;
  /** What the week asks in km (long walk at its weekly size, minus what work days don't ask). */
  weekTargetKm: (p: WeekPlan) => number;
  longNotes: (p: WeekPlan, kind: string) => { challenge: boolean; notes: string[] };
  keyClimb: (x: KeySession, km: number) => number | null;
};

/** A regular goal on a work day is half a regular day (not made up elsewhere). */
export const WORK_DAY = 0.5;

/**
 * Training for a walk on a date (or "any sport" off): everything in km.
 * A weekly km volume, a long walk and a brisk walk as key sessions, regular
 * days sharing what's left of the week.
 */
export function walkingFocus(d: WalkingDeps): FocusStrategy {
  const { settings, activities } = d;
  const rf = settings.rideFactor;
  return {
    id: 'walking',
    unit: UNITS.km,
    planWeek: () => ({}),
    needsRecompute: () => false,

    dayGoal(i: DayInput) {
      const { date, plan, key, history, statuses, readiness } = i;
      const volume = plan.volume;
      if (!volume) {
        return key
          ? generateKeySession({ date, kind: key.kind, settings, activities, history, readiness, targetKm: 5, feelings: d.feelings })
          : generateGoal({ date, settings, activities, history, statuses, readiness, kind: i.kind });
      }
      const split = d.splitOf(plan);
      const monday = plan.week;
      if (key && key.kind === 'brisk_walk' && settings.heartIntervals && !volume.light) {
        // Heart-health intervals instead of the brisk walk (not on light weeks: those stay easy).
        return intervalsDay(date, history, volume.notes);
      }
      if (key) {
        return generateKeySession({
          date,
          kind: key.kind,
          feelings: d.feelings,
          settings,
          activities,
          history,
          readiness,
          targetKm: d.keyKm(key, split),
          ascentM: d.keyClimb(key, d.keyKm(key, split)),
          light: !!volume.light,
          weekNotes: [...d.longNotes(plan, key.kind).notes, ...volume.notes],
          challenge: d.longNotes(plan, key.kind).challenge,
        });
      }
      // Mid-week rebalancing: what's left of the week over the days left.
      // A key session swapped for something else (and done) counts as its km, not the ride's walk-equivalent.
      const swapCredit = plan.sessions
        .filter((x) => x.swapped && x.swapped >= monday && x.swapped < date && d.doneOn(x.swapped))
        .reduce((t, x) => t + Math.max(0, d.keyKm(x, split) - weekKm(activities, x.swapped!, rf, x.swapped!)), 0);
      const doneKm = weekKm(activities, monday, rf, addDays(date, -1)) + swapCredit;
      const keyAhead = plan.sessions.filter((x) => !x.dropped && x.day >= date);
      const swapped = plan.sessions.find((x) => x.swapped === date);
      const dayKm = rebalancedDayKm({
        plannedDayKm: split.regularDayKm,
        weekKm: d.weekTargetKm(plan),
        doneKm,
        keyKmLeft: keyAhead.reduce((t, x) => t + d.keyKm(x, split), 0),
        daysLeft: daysBetween(date, addDays(monday, 6)) + 1,
        keyDaysLeft: keyAhead.length,
        restLeft: i.restLeft + i.otherDaysLeft,
      });
      const workDay = d.busy.includes(date);
      const coachLight = date === d.today && settings.coachToday?.date === d.today ? settings.coachToday : null;
      const shareKm =
        Math.round(
          (swapped ? d.keyKm(swapped, split) : dayKm * (workDay ? WORK_DAY : 1)) * (coachLight ? coachLight.factor : 1) * 10,
        ) / 10;
      const planNotes = [
        `This week: ${d.weekTargetKm(plan)} km (${Math.round(doneKm * 10) / 10} done so far). ${swapped ? `Today: the key session’s ${shareKm} km.` : `Today’s share: ${shareKm} km.`}`,
        ...(workDay ? ['Work day (from your calendar): half a regular day, not made up on other days.'] : []),
        ...(coachLight ? coachTodayNotes(coachLight) : []),
        ...volume.notes,
      ];
      const yesterday = addDays(date, -1);
      return generateGoal({
        date,
        settings,
        activities,
        history,
        statuses,
        readiness,
        kind: i.kind,
        dayKm: shareKm,
        planNotes,
        recoveryNotes:
          date === d.today && d.coachRest
            ? coachRestNotes(d.coachRest.reason)
            : recoveryAfter(weekKm(activities, yesterday, rf, yesterday), split.regularDayKm),
        // A day the coach adjusted with you is an easy one (zone 2, no boss).
        light: !!volume.light || !!coachLight,
        aerobic: isAerobicPhase(date, settings.event),
        swapFor: swapped?.kind,
      });
    },

    previewKey(x, p, history) {
      if (!p.volume) return null;
      const split = d.splitOf(p);
      return generateKeySession({
        date: x.day,
        kind: x.kind,
        feelings: d.feelings,
        settings,
        activities,
        history,
        targetKm: d.keyKm(x, split),
        ascentM: d.keyClimb(x, d.keyKm(x, split)),
        challenge: d.longNotes(p, x.kind).challenge,
      }).goal;
    },

    week(p, upTo): WeekProgress {
      const target = d.weekTargetKm(p);
      const done = Math.round(weekKm(activities, p.week, rf, upTo) * 10) / 10;
      return { unit: 'km', target, done, left: Math.max(0, Math.round((target - done) * 10) / 10) };
    },
  };
}
