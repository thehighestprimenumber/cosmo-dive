import { walkingPace } from '../../domain/aim';
import { DEFAULT_PACE_S_PER_M } from '../../domain/allday';
import {
  cardioKindFor,
  cardioSplit,
  challengeHeart,
  dayHeart,
  heartRatio,
  heartWorth,
  isBigHeartDay,
  planCardioWeek,
  rebalancedDayHeart,
  recentWeekHeart,
  sizeCardioGoal,
  typicalWeekHeart,
  usualLongHeart,
  weekHeart,
  type CardioKind,
} from '../../domain/cardio';
import { addDays, daysBetween } from '../../domain/dates';
import { hardestIn } from '../../domain/effort';
import { formatMinutes, goalTitle } from '../../domain/format';
import { BOSS_FACTOR, isBossDay, XP } from '../../domain/game';
import { PLAN_VERSION, usualZoneSeconds } from '../../domain/generator';
import type { KeySession, WeekPlan } from '../../domain/plan';
import { coachRestNotes, RECOVERY_MINUTES } from '../../domain/recovery';
import { STRENGTH_PER_WEEK } from '../../domain/strength';
import type { DailyGoal, DateKey, GoalSpec } from '../../domain/types';
import { UNITS } from '../../domain/units';
import { coachTodayNotes, intervalsDay } from './shared';
import type { DayInput, FocusDeps, FocusStrategy, WeekProgress } from './types';
import { WORK_DAY } from './walking';

export type CardioDeps = FocusDeps & {
  /** Your period is due that week: true / false with a known cycle, null otherwise. */
  periodWeek: (monday: DateKey) => boolean | null;
};

/** The intensity session: Zone 3+ minutes start here until your usual is known… */
const INTENSITY_START_MIN = 15;
/** …and grow at most this much over your usual Zone 3+ time. */
const INTENSITY_STEP = 1.25;
const INTENSITY_MIN = 10;

/**
 * General health: one currency, heart minutes (see domain/cardio.ts). The
 * week's target grows gently toward the WHO's 150; the long session and the
 * intensity session take their shares; regular days share what's left, each
 * in a different goal type worth the same heart minutes.
 */
export function cardioFocus(d: CardioDeps): FocusStrategy {
  const { settings, activities } = d;
  const maxHr = settings.maxHr;
  const live = (p: WeekPlan) => p.sessions.filter((x) => !x.dropped || x.swapped);
  const challengeFor = (p: WeekPlan, monday: DateKey, weeklyLong: number) => {
    const prev = d.prevChallengeDay(monday);
    return challengeHeart(usualLongHeart(activities, monday, maxHr), prev ? dayHeart(activities, prev, maxHr) : null, weeklyLong);
  };
  const splitOf = (p: WeekPlan) => {
    const target = p.cardio?.target ?? 0;
    const ls = live(p);
    const sessions = { long: ls.some((x) => x.kind === 'long_walk'), intensity: ls.some((x) => x.kind === 'brisk_walk') };
    // Strength days are their own goal: the week's cardio goes to the other days.
    const off = settings.restDaysPerWeek + (settings.strengthInGoal ? STRENGTH_PER_WEEK : 0);
    const plain = cardioSplit(target, off, sessions);
    const challenge = sessions.long && d.isChallengeWeek(p) ? challengeFor(p, p.week, plain.long) : null;
    return challenge != null ? cardioSplit(target, off, sessions, challenge) : plain;
  };
  const keyHeart = (x: KeySession, p: WeekPlan) => (x.kind === 'long_walk' ? splitOf(p).long : splitOf(p).intensity);
  const ratioPace = (date: DateKey) => {
    const recent = activities.filter((a) => a.start < new Date(date + 'T00:00:00').getTime());
    return { ratio: heartRatio(activities, date, maxHr), pace: walkingPace(recent) ?? DEFAULT_PACE_S_PER_M };
  };
  /** "≈ 40 min moving ≈ 3.2 km walking": the same heart minutes in other goal types. */
  const equivalents = (heart: number, date: DateKey) => {
    const { ratio, pace } = ratioPace(date);
    const t = sizeCardioGoal('duration', heart, ratio, pace);
    const km = sizeCardioGoal('distance', heart, ratio, pace);
    return `${Math.round(heart)} heart minutes ≈ ${goalTitle(t, settings).replace('Move for ', '')} moving ≈ ${goalTitle(km, settings).replace(/^(Walk|Ride) /, '').replace(/ \(or .*\)$/, '')} walking.`;
  };

  /** Zone 3+ minutes for the intensity session: a step over your usual, never the whole share at once. */
  const intensityGoal = (heart: number, date: DateKey, light: boolean): { goal: GoalSpec; notes: string[] } => {
    const zone = light ? 2 : 3;
    const spec = { kind: 'hr_zone' as const, zone: zone as 2 | 3, seconds: 0 };
    const recent = activities.filter((a) => {
      const day = new Date(a.start);
      return day.getTime() < new Date(date + 'T00:00:00').getTime() && day.getTime() >= new Date(addDays(date, -90) + 'T00:00:00').getTime();
    });
    const usual = usualZoneSeconds(spec, recent, settings);
    const cap = usual != null ? Math.max(INTENSITY_MIN * 60, usual * INTENSITY_STEP) : INTENSITY_START_MIN * 60;
    const seconds = Math.round(Math.min(heart * 60, cap) / 60) * 60;
    const notes = [
      `⚡ Intensity, this week’s second key session: minutes with your heart rate up in Zone ${zone} or higher, any sport (a brisk or uphill walk, a ride with some push, dancing).`,
      ...(heart * 60 > cap
        ? [
            usual != null
              ? `A step over your usual Zone ${zone}+ time (${formatMinutes(usual)}), not the week’s full share (${Math.round(heart)} heart minutes) at once.`
              : `A starter goal while we learn your usual Zone ${zone}+ time.`,
          ]
        : []),
    ];
    return { goal: { ...spec, seconds: Math.max(INTENSITY_MIN * 60, seconds) }, notes };
  };

  const withReadiness = (heart: number, i: DayInput, notes: string[]) => {
    if (i.readiness && i.readiness.level !== 'unknown') {
      notes.push(...i.readiness.notes);
      return heart * i.readiness.factor;
    }
    return heart;
  };

  return {
    id: 'cardio',
    unit: UNITS.heart_min,

    planWeek(monday, prev, provisional, coachFactor) {
      const start = typicalWeekHeart(activities, monday, maxHr) ?? 90;
      const week = planCardioWeek({
        monday,
        settings,
        start,
        prev: prev?.cardio ? { week: prev.cardio, actual: weekHeart(activities, prev.week, maxHr) } : null,
        periodWeek: d.periodWeek(monday),
        lastWeekHardest: hardestIn(d.feelings, addDays(monday, -7)),
        recent: recentWeekHeart(activities, monday, maxHr),
        coachFactor,
      });
      return { cardio: { ...week, v: PLAN_VERSION, ...(provisional ? { provisional: true } : {}) } };
    },

    needsRecompute: (p) => !p.cardio || !!p.cardio.provisional || p.cardio.v !== PLAN_VERSION,

    dayGoal(i: DayInput): DailyGoal {
      const { date, plan, key } = i;
      const cw = plan.cardio!;
      const light = !!cw.light;
      const split = splitOf(plan);
      const { ratio, pace } = ratioPace(date);
      const hasHr = activities.some((a) => a.hr.length >= 2);
      const goalOf = (goal: GoalSpec, base: number, notes: string[], extra: Partial<NonNullable<DailyGoal['meta']>> = {}): DailyGoal => ({
        date,
        goal,
        planVersion: PLAN_VERSION,
        meta: { base: Math.round(base), notes, readiness: i.readiness?.level ?? 'unknown', ...extra },
      });

      // Key sessions.
      if (key && key.kind === 'brisk_walk' && settings.heartIntervals && !light) {
        return { ...intervalsDay(date, i.history, cw.notes), meta: { ...intervalsDay(date, i.history, cw.notes).meta!, key: 'brisk_walk' } };
      }
      if (key && (key.kind === 'long_walk' || key.kind === 'brisk_walk')) {
        const challenge = key.kind === 'long_walk' && d.isChallengeWeek(plan);
        const heart = keyHeart(key, plan);
        const notes: string[] = [];
        if (key.kind === 'long_walk') {
          notes.push(
            challenge
              ? `🏆 Monthly challenge, any sport: your biggest session of the month (25% over your usual longest, ${Math.round(heart)} heart minutes), in one outing or a few. Worth ${XP.boss} XP.`
              : `🌿 Long cardio, this week’s long session (${Math.round(heart)} heart minutes), any sport: walk, ride, dance, kayak…`,
          );
          const h = withReadiness(heart, i, notes);
          notes.push(`≈ ${equivalents(h, date)}`, ...cw.notes);
          return goalOf(sizeCardioGoal('duration', h, ratio, pace), heart, notes, { key: 'long_walk', ...(challenge ? { challenge: true } : {}) });
        }
        const it = intensityGoal(withReadiness(heart, i, notes), date, light);
        return goalOf(it.goal, heart, [...it.notes, ...notes, ...cw.notes], { key: 'brisk_walk' });
      }

      // Rest agreed with the coach, or a recovery day after a very big one.
      const yesterday = addDays(date, -1);
      const yHeart = dayHeart(activities, yesterday, maxHr);
      if (!i.kind && date === d.today && d.coachRest) {
        return goalOf({ kind: 'duration', seconds: RECOVERY_MINUTES * 60 }, RECOVERY_MINUTES * 60, coachRestNotes(d.coachRest.reason), { recovery: true });
      }
      if (!i.kind && isBigHeartDay(yHeart, split.regular)) {
        return goalOf({ kind: 'duration', seconds: RECOVERY_MINUTES * 60 }, RECOVERY_MINUTES * 60, [
          `🛌 Recovery day: yesterday you did ${Math.round(yHeart)} heart minutes, ${Math.round((yHeart / Math.max(1, split.regular)) * 10) / 10}× a regular day (${split.regular}).`,
          `Rest today, or an easy ${RECOVERY_MINUTES}-minute stroll. Resting doesn't use one of your rest days or touch your streak.`,
        ], { recovery: true });
      }

      // A key session swapped for another goal type today: its heart minutes, in that type.
      const swapped = plan.sessions.find((x) => x.swapped === date);
      if (swapped) {
        const heart = keyHeart(swapped, plan);
        const kind: CardioKind = i.kind ?? (swapped.kind === 'long_walk' ? 'duration' : 'hr_zone');
        const notes = [`🔁 In place of this week’s ${swapped.kind === 'long_walk' ? 'long session' : 'intensity session'}: ${equivalents(heart, date)}`];
        const h = withReadiness(heart, i, notes);
        return goalOf(sizeCardioGoal(kind, h, ratio, pace), heart, [...(i.kind ? ['You picked this goal type for today.'] : []), ...notes, ...cw.notes]);
      }

      // A regular day: its share of what's left of the week.
      const monday = plan.week;
      const done = weekHeart(activities, monday, maxHr, yesterday);
      const keyAhead = plan.sessions.filter((x) => !x.dropped && x.day >= date);
      const share = rebalancedDayHeart({
        planned: split.regular,
        target: cw.target,
        done,
        keyLeft: keyAhead.reduce((t, x) => t + keyHeart(x, plan), 0),
        daysLeft: daysBetween(date, addDays(monday, 6)) + 1,
        keyDaysLeft: keyAhead.length,
        restLeft: i.restLeft + i.otherDaysLeft,
      });
      const workDay = d.busy.includes(date);
      const coachLight = date === d.today && settings.coachToday?.date === d.today ? settings.coachToday : null;
      let heart = share * (workDay ? WORK_DAY : 1) * (coachLight ? coachLight.factor : 1);
      const notes: string[] = [
        ...(i.kind ? ['You picked this goal type for today.'] : []),
        `This week: ${cw.target} heart minutes (${Math.round(done)} done so far). Today’s share: ${Math.round(heart)}.`,
        ...(workDay ? ['Work day (from your calendar): half a regular day, not made up on other days.'] : []),
        ...(coachLight ? coachTodayNotes(coachLight) : []),
      ];
      heart = withReadiness(heart, i, notes);
      const boss = isBossDay(date) && !light && !coachLight;
      if (boss) {
        heart *= BOSS_FACTOR;
        notes.push(`⚔️ Boss day: 25% harder, worth ${XP.boss} XP.`);
      }
      const kind: CardioKind = i.kind ?? cardioKindFor(date, hasHr);
      notes.push(`Every goal type is worth the same today: ${equivalents(heart, date)}`, ...cw.notes);
      return goalOf(sizeCardioGoal(kind, heart, ratio, pace), share, notes, boss ? { boss: true } : {});
    },

    previewKey(x, p) {
      if (!p.cardio || (x.kind !== 'long_walk' && x.kind !== 'brisk_walk')) return null;
      const heart = keyHeart(x, p);
      if (x.kind === 'brisk_walk') {
        if (settings.heartIntervals && !p.cardio.light) return null;
        return intensityGoal(heart, x.day, !!p.cardio.light).goal;
      }
      const { ratio, pace } = ratioPace(x.day);
      return sizeCardioGoal('duration', heart, ratio, pace);
    },

    week(p, upTo): WeekProgress {
      const target = p.cardio?.target ?? 0;
      const done = Math.round(weekHeart(activities, p.week, maxHr, upTo));
      return { unit: 'heart_min', target, done, left: Math.max(0, target - done) };
    },
  };
}

/** A goal's worth in heart minutes for you today (for the coach and the Week tab). */
export function cardioWorth(goal: GoalSpec, activities: Parameters<typeof heartRatio>[0], date: DateKey, maxHr: number): number | null {
  const recent = activities.filter((a) => a.start < new Date(date + 'T00:00:00').getTime());
  return heartWorth(goal, heartRatio(activities, date, maxHr), walkingPace(recent) ?? DEFAULT_PACE_S_PER_M);
}
