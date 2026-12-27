import { suggestedMaxHr, sustainedPeak } from '../domain/zones';
import { heartMinutes, intervalsGoal, LEVELS, nextLevel, SESSIONS_PER_LEVEL, WHO_WEEKLY_MIN } from '../domain/intervals';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  deleteGoal,
  insertGoal,
  lastGoalDate,
  loadGoals,
  loadResults,
  loadExtras,
  loadFeelings,
  loadWeekPlan,
  saveResults,
  saveSettings,
  saveWeekPlan,
} from '../data/db';
import { isAerobicPhase, WEEKLY_ZONE2_SHARE, zone2Minutes } from '../domain/aerobic';
import { DEFAULT_PACE_S_PER_M, withAllDayWalking } from '../domain/allday';
import { ACTIVE_TIME_DAYS, combineActive, intensitySeconds, raisedBpm, raisedSeconds } from '../domain/activeTime';
import { cycleInfo, isPeriodWeek, nextPeriod, type Period } from '../domain/cycle';
import { hasElevationData, longWalkClimb, typicalClimbPerKm } from '../domain/elevation';
import {
  dropSession,
  swapSession,
  forwardMissed,
  RESTORE_DAYS,
  isSessionGoal,
  restoreSession,
  switchedAway,
  freeDays,
  goalKindOf,
  isMovable,
  moveSession,
  nextWeekVisible,
  normalizePlan,
  planWeek,
  sessionOn,
  type KeySession,
  avoidBusyDays,
  type SessionKind,
  type ShiftMove,
  type WeekPlan,
} from '../domain/plan';
import type { WorkCalendar } from './calendar';
import type { WeatherSource } from './weather';
import { weatherSuggestions, type DayForecast, type WeatherSuggestion } from '../domain/weather';
import { hardestIn, sessionToRate } from '../domain/effort';
import { type StrengthTarget, bigDay, FOCUS_NAME, STRENGTH_XP, strengthDaysIn, strengthDone, strengthDoneDays, strengthFor } from '../domain/strength';
import { upcomingChallenges, type UpcomingChallenge } from '../domain/challenge';
import { CHALLENGE_MOVE_WEEKS, cappedLongKm, challengeWeekOf, isChallengeWeek, planVolume, upcomingChallenge, rebalancedDayKm, recentWeeksKm, typicalWeekKm, usualLongKm, weekKm, weekSplit, type WeekVolume } from '../domain/volume';
import { generateKeySession } from '../domain/sessions';
import { withCoachFactor } from '../domain/coach';
import { coachRestNotes, recoveryAfter } from '../domain/recovery';
import { aimSuggestion, dailyAverageKm, walkingPace } from '../domain/aim';
import {
  aimMonthTarget,
  earnedAchievements,
  levelFor,
  monthKm,
  monthOf,
  monthTarget,
  totalXp,
  type AchievementId,
} from '../domain/game';
import { addDays, dateRange, daysBetween, endOfDay, mondayOf, startOfDay, toDateKey } from '../domain/dates';
import { baselineFor, generateGoal, LOOKBACK_DAYS, PLAN_VERSION } from '../domain/generator';
import { activitiesOn, progressOf, withMovementKm } from '../domain/progress';
import { usualStartTime, type TimeOfDay } from '../domain/habits';
import { readinessFor, type Night, type ReadinessLevel } from '../domain/readiness';
import { computeStreak, type StreakState } from '../domain/streak';
import type { Activity, DailyGoal, DateKey, DayResult, DayStatus, GoalMeta, GoalSpec, Progress, RegularKind, Settings } from '../domain/types';
import type { ActivitySource } from '../sources/ActivitySource';

/** Days that are always re-checked against Health Connect (late syncs, edits, deletions). */
export const RECHECK_DAYS = 35;
/** Never back-fill more than this many days of goals after a long break. */
const BACKFILL_MAX_DAYS = 90;
/** A regular goal on a work day is 70% of the day's share. */
/** A work day (from your calendar) asks for half a regular day; the other half isn't made up elsewhere. */
const WORK_DAY = 0.5;

export type DayView = {
  date: DateKey;
  goal: GoalSpec | null;
  value: number;
  done: boolean;
  status: DayStatus;
  meta?: GoalMeta;
  /** Days with strength in the goal: done, and whether by a tick (so it can be unticked). */
  strengthDone?: boolean;
  strengthTicked?: boolean;
};

export type Snapshot = {
  today: DateKey;
  todayGoal: GoalSpec | null | undefined;
  /** Why today's goal is what it is. */
  todayNotes: string[];
  todayReadiness: ReadinessLevel;
  /** When you usually start moving, learned from the last 4 weeks. */
  usualTime: TimeOfDay | null;
  todayBoss: boolean;
  /** Today is this month's challenge walk. */
  todayChallenge: boolean;
  /** Monthly challenge: the challenge weeks among this and next week's plans, and this month's (its Monday). */
  challenge: {
    weeks: DateKey[];
    thisMonth: DateKey;
    byCycle: boolean;
    /** The next challenges with their day and size (estimates beyond next week), to block the time. */
    next: UpcomingChallenge[];
    /** The challenge you can move now: this week's, or the next one. */
    upcoming: { month: string; week: DateKey; done: boolean; moved: boolean; periodWeeks: DateKey[] };
  };
  /** Today is a recovery day after a very big day. */
  todayRecovery: boolean;
  /** Your 1–10 ratings of key sessions, last week and this week. */
  feelings: Record<DateKey, number>;
  /** A key session done today or yesterday, waiting for "how did it feel?". */
  toRate: { date: DateKey; kind: SessionKind } | null;
  /** Active minutes from all-day heart rate today (for Diagnostics): threshold, minutes, readings. */
  activeTime: {
    thresholdBpm: number;
    todayS: number | null;
    readingsToday: number;
    medianGapS: number | null;
    /** Move minutes today from Health Connect activity intensity (null: none shared). */
    moveTodayS: number | null;
  };
  /** Work days from your calendar, this week and next. */
  busyDays: DateKey[];
  /** Why each work day is one: the calendar events (title, time). */
  busyWhy: Record<DateKey, string[]>;
  /** Highest heart rate held for 2 min in a workout (recent weeks), to sanity-check max heart rate. */
  hrPeak: { bpm: number; date: DateKey; top: number; suggestedMax: number } | null;
  /** Key sessions this sync moved off a work day. */
  shiftMoves: ShiftMove[];
  /** The forecast (if you set your town) and walks worth moving because of it. */
  weather: { forecast: DayForecast[]; suggestions: WeatherSuggestion[] };
  /** Strength & mobility sessions ticked off this week, and whether today. */
  strength: {
    thisWeek: DateKey[];
    today: boolean;
    /** Ticked by hand (or from the watch) today, so it can be unticked. */
    ticked: boolean;
    /** Today's strength part of the goal, if today has one. */
    target: StrengthTarget | null;
  };
  /** This week's km: planned, done, left, last week's, and each session's share. */
  week: {
    volume: WeekVolume;
    split: ReturnType<typeof weekSplit>;
    doneKm: number;
    /** What the week really asks: the long walk at its weekly size, minus what work days don't ask. */
    targetKm: number;
    /** WHO heart minutes this week (Zone 2–3, plus Zone 4–5 counted twice), from workouts. */
    heart: { moderate: number; vigorous: number; total: number; target: number };
    leftKm: number;
    lastWeekKm: number;
    /** The 4 weeks before this one, oldest first. */
    recentWeeksKm: number[];
    /** Zone 2 minutes this week vs. ~35% of the week's walking time; `aerobic` = altitude base phase. */
    zone2: { minutes: number; targetMin: number; aerobic: boolean };
    /** Metres climbed this week, and whether your walks come with elevation at all. */
    climbM: number;
    elevationKnown: boolean;
  };
  /** Your cycle, if known (period records or "started today" taps). */
  cycle: {
    cycleDays: number;
    source: 'history' | 'settings';
    periodDays: number;
    periodSource: 'history' | 'default';
    /** Recent cycle lengths from your records, oldest first (at most 6). */
    recentGaps: number[];
    lastKnown: Period;
    knownCount: number;
    next: Period | null;
  } | null;
  /** This week's key sessions, and next week's from Sunday evening. */
  plan: WeekPlan;
  nextPlan: WeekPlan | null;
  /** Key sessions this sync moved forward because their day passed. */
  forwarded: KeySession[];
  /** Estimated targets for upcoming key sessions (final targets are set on the day). */
  previews: Record<DateKey, GoalSpec | null>;
  /** Your aim (km/day on average) and your actual average over the last 14 days. */
  aim: { km: number; averageKm: number; suggestion: number | null } | null;
  game: {
    xp: number;
    level: number;
    /** XP into the current level, and XP the level spans. */
    into: number;
    needed: number;
    month: string;
    monthKm: number;
    monthTarget: number;
    achievements: Record<string, DateKey>;
    /** Achievements unlocked by this sync. */
    newlyUnlocked: AchievementId[];
  };
  todayProgress: Progress | null;
  todayActivities: Activity[];
  streak: StreakState;
  days: Map<DateKey, DayView>;
  syncedAt: number;
};

/**
 * The one place that talks to both the database and the activity source:
 * 1. creates goals for any days that don't have one yet (oldest first, so each
 *    one only sees the days before it),
 * 2. re-measures recent days against the activities,
 * 3. replays the streak.
 *
 * `fullRebuild` re-measures every day since the plan started.
 * `regenerateToday` replaces today's goal (e.g. after settings change), and
 * so does a goal made by older rules — but never one you already completed.
 */
export async function refresh(
  db: SQLiteDatabase,
  source: ActivitySource,
  settings: Settings,
  opts: {
    now?: Date;
    fullRebuild?: boolean;
    regenerateToday?: boolean;
    todayKind?: RegularKind;
    /** Put this day's goal back to the plan's (undo a goal type you picked that day, even once done). */
    restoreDay?: DateKey;
    /** Work days from your calendar (optional). */
    calendar?: WorkCalendar | null;
    /** The forecast for your town (optional). */
    weather?: WeatherSource | null;
  } = {},
): Promise<Snapshot> {
  const today = toDateKey(opts.now ?? new Date());
  const start = settings.startDate;

  const maxKey = (a: DateKey, b: DateKey) => (a > b ? a : b);
  const minKey = (a: DateKey, b: DateKey) => (a < b ? a : b);

  const recheckFrom = opts.fullRebuild ? start : maxKey(start, addDays(today, -RECHECK_DAYS));
  const last = await lastGoalDate(db);
  let generateFrom = maxKey(last ? addDays(last, 1) : start, maxKey(start, addDays(today, -BACKFILL_MAX_DAYS)));

  // Undo a goal type picked that day: the planned key session goes back and the day's goal is remade.
  const restore = opts.restoreDay && opts.restoreDay <= today && opts.restoreDay >= maxKey(start, addDays(today, -RESTORE_DAYS)) ? opts.restoreDay : null;
  if (restore) {
    const monday = mondayOf(restore);
    const saved = await loadWeekPlan(db, monday);
    const p = saved ? normalizePlan(saved) : null;
    const stored = (await loadGoals(db, restore, restore))[0];
    const s = switchedAway(p, restore, { kind: stored?.goal?.kind, switchedFrom: stored?.meta?.switchedFrom }, true);
    if (p && s) {
      await saveWeekPlan(db, restoreSession(p, s.id, restore));
      await deleteGoal(db, restore);
      generateFrom = minKey(generateFrom, restore);
    }
  }

  const goals = new Map((await loadGoals(db, start, today)).map((g) => [g.date, g]));
  const todays = goals.get(today);

  // Sleep for readiness: needed when making goals, or to redo today's goal once
  // last night's sleep has synced (it was made before you woke up).
  const waitingForSleep = todays?.meta?.readiness === 'unknown';
  const nightsFrom = addDays(minKey(generateFrom, today), -16);
  const nights =
    source.getNights && (generateFrom <= today || waitingForSleep)
      ? await source.getNights(startOfDay(nightsFrom), endOfDay(today)).catch(() => [] as Night[])
      : [];
  const sleepArrived = waitingForSleep && nights.some((n) => n.date === today);

  // A goal type you picked for today survives today's goal being redone (new rules, sleep, coach).
  const pickedToday =
    todays?.goal && ['distance', 'duration', 'hr_zone'].includes(todays.goal.kind) &&
    (todays.meta?.notes.includes('You picked this goal type for today.') || !!todays.meta?.switchedFrom)
      ? (todays.goal.kind as RegularKind)
      : undefined;
  const mayReplaceToday =
    !!todays && (opts.regenerateToday || todays.planVersion < PLAN_VERSION || sleepArrived);

  // Weekly plan (key sessions). Making one needs the same history as making goals.
  const now = opts.now ?? new Date();
  const thisMonday = mondayOf(today);
  let plan = await loadWeekPlan(db, thisMonday);

  // Generating a goal needs LOOKBACK_DAYS of history; otherwise only the re-checked days.
  const firstToGenerate = mayReplaceToday || !plan ? minKey(generateFrom, today) : generateFrom;
  const fetchFrom =
    firstToGenerate <= today ? addDays(minKey(recheckFrom, firstToGenerate), -LOOKBACK_DAYS) : recheckFrom;
  const sessions = await source.getActivities(startOfDay(fetchFrom), endOfDay(today));
  // Add each day's distance outside recorded workouts (what Samsung shows as "distance while active").
  const dailyDistance = source.getDailyDistance
    ? await source.getDailyDistance(startOfDay(fetchFrom), endOfDay(today)).catch(() => ({}))
    : {};
  // Active minutes outside workouts, from the watch's all-day heart rate (last 2 weeks).
  const hrFrom = addDays(today, -(ACTIVE_TIME_DAYS - 1));
  const allDayHr = source.getHeartRate
    ? await source.getHeartRate(startOfDay(hrFrom), endOfDay(today)).catch(() => [])
    : [];
  const hrActive = raisedSeconds(allDayHr, raisedBpm(settings.maxHr), sessions);
  // Move minutes (Health Connect activity intensity, e.g. Google Fit), when shared.
  const moveIntervals = source.getMoveMinutes
    ? await source.getMoveMinutes(startOfDay(hrFrom), endOfDay(today)).catch(() => [])
    : [];
  const moveActive = intensitySeconds(moveIntervals, sessions);
  const activeSeconds = combineActive(moveActive, hrActive);
  const activities = withMovementKm(
    withAllDayWalking(sessions, dailyDistance, walkingPace(sessions) ?? undefined, activeSeconds),
    walkingPace(sessions) ?? DEFAULT_PACE_S_PER_M,
  );

  // How hard key sessions felt (your ratings), and strength sessions ticked off.
  const feelings = await loadFeelings(db, addDays(fetchFrom, -7), today);
  const strengthTicks = (await loadExtras(db, minKey(start, addDays(thisMonday, -7)), today))
    .filter((x) => x.kind === 'strength')
    .map((x) => x.date);
  // Ticked, from the watch, or a strength workout in Health Connect.
  const strengthDays = strengthDoneDays(strengthTicks, activities);
  // Work days from your calendar, this week and next.
  const busyWhy: Record<DateKey, string[]> = opts.calendar?.busyWhy
    ? await opts.calendar.busyWhy(thisMonday, addDays(thisMonday, 13)).catch(() => ({}))
    : {};
  const notWork = new Set(settings.notWorkDays ?? []);
  const busy = (opts.calendar
    ? opts.calendar.busyWhy
      ? Object.keys(busyWhy).sort()
      : await opts.calendar.busyDays(thisMonday, addDays(thisMonday, 13)).catch(() => [] as DateKey[])
    : []
  ).filter((d) => !notWork.has(d));
  const forecast = opts.weather ? await opts.weather.forecast().catch(() => [] as DayForecast[]) : [];
  const strengthTotal = (await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM extras WHERE kind = 'strength'"))?.n ?? 0;

  // A day's progress: its walking goal, and its strength part when it has one (both needed).
  const progressFor = (daily: DailyGoal | undefined, d: DateKey): Progress | null => {
    if (!daily?.goal) return null;
    const p = progressOf(daily.goal, activitiesOn(d, activities), settings);
    // With strength off in Settings, no day asks for it (not even days made while it was on).
    const st = settings.strengthInGoal ? daily.meta?.strength : undefined;
    if (!st) return p;
    const stDone = strengthDone(st, d, strengthTicks, activities);
    return { ...p, done: p.done && (stDone || bigDay(p.value, p.target)), strength: { ...st, done: stDone } };
  };
  const doneOn = (d: DateKey) => !!progressFor(goals.get(d), d)?.done;
  const rf = settings.rideFactor;

  // Your cycle (optional): known and predicted periods place the light week.
  const periodRecords = source.getPeriods
    ? await source.getPeriods(startOfDay(addDays(today, -400)), endOfDay(today)).catch(() => [] as Period[])
    : [];
  const cycle = cycleInfo(periodRecords, settings.periodStarts, settings.cycleDays);

  // The weekly-volume plan: how many km a week, from your recent weeks toward your goal.
  const startKm = () => {
    const typical = typicalWeekKm(activities, today, rf);
    if (typical != null) return typical;
    const day = baselineFor({ kind: 'distance', meters: 0, suggestedSport: 'walk' }, activities, settings);
    return ((day?.value ?? 3000) / 1000) * Math.max(1, 7 - settings.restDaysPerWeek);
  };
  const volumeFor = async (monday: DateKey, provisional: boolean): Promise<WeekVolume> => {
    const prevPlan = await loadWeekPlan(db, addDays(monday, -7));
    const prev = prevPlan?.volume
      ? { volume: prevPlan.volume, actualKm: weekKm(activities, addDays(monday, -7), rf) }
      : null;
    const v = planVolume({
      monday,
      settings,
      startKm: startKm(),
      prev,
      periodWeek: cycle ? isPeriodWeek(monday, cycle) : null,
      lastWeekHardest: hardestIn(feelings, addDays(monday, -7)),
      recentKm: recentWeeksKm(activities, monday, rf),
    });
    return { ...v, v: PLAN_VERSION, ...(provisional ? { provisional: true } : {}) };
  };
  // A week change you accepted from the coach survives the week's km being recomputed.
  const coached = async (monday: DateKey, provisional: boolean, factor?: number) =>
    withCoachFactor(await volumeFor(monday, provisional), factor);
  const trekDaysIn = (monday: DateKey): DateKey[] => {
    const ev = settings.event;
    if (!ev) return [];
    return Array.from({ length: ev.days ?? 1 }, (_, i) => addDays(ev.date, i)).filter(
      (d) => mondayOf(d) === monday,
    );
  };
  const makePlan = async (monday: DateKey, firstDay: DateKey, provisional: boolean): Promise<WeekPlan> => {
    const volume = await volumeFor(monday, provisional);
    const p = planWeek(monday, firstDay, activities, settings, {
      busy,
      backToBack: volume.backToBack,
      trekDays: trekDaysIn(monday).filter((d) => d >= firstDay),
    });
    return { ...p, volume };
  };

  if (plan) plan = normalizePlan(plan);
  if (!plan) {
    plan = await makePlan(thisMonday, maxKey(today, start), false);
    await saveWeekPlan(db, plan);
  } else if (!plan.volume || plan.volume.provisional || plan.volume.v !== PLAN_VERSION || opts.regenerateToday) {
    // Plans from before weekly volumes, plans made on Sunday for this week, or
    // a changed aim / event: (re)compute this week's km, keeping the days you arranged.
    plan = { ...plan, volume: await coached(thisMonday, false, plan.coach?.factor) };
    await saveWeekPlan(db, plan);
  }
  // Missed key sessions slide to the next free day this week.
  // A day just put back is judged once its goal is remade (below), not before.
  const forwarded = forwardMissed(plan, today, (d) => d === restore || doneOn(d));
  if (forwarded.moved.length || forwarded.plan !== plan) {
    plan = forwarded.plan;
    await saveWeekPlan(db, plan);
  }
  // Key sessions that landed on a work day move to a free day (unless you placed them).
  const shiftMoves: ShiftMove[] = [];
  if (busy.length) {
    const r = avoidBusyDays(plan, busy, today, doneOn(today));
    if (r.moved.length) {
      plan = r.plan;
      shiftMoves.push(...r.moved);
      await saveWeekPlan(db, plan);
    }
  }
  // You picked another goal type for today: today's key session moves on.
  const todaysSession = sessionOn(plan, today);
  let switchedFrom: string | undefined;
  if (opts.todayKind && todaysSession && isMovable(todaysSession)) {
    switchedFrom = todaysSession.id;
    // General health (no dated goal): today's goal replaces it, sized as its equivalent.
    // Training for a date: it moves on to the next free day.
    const to = freeDays(plan, today, true, todaysSession.id)[0];
    plan = !settings.event
      ? swapSession(plan, todaysSession.id, today)
      : to
        ? moveSession(plan, todaysSession.id, to, today, true)
        : dropSession(plan, todaysSession.id);
    await saveWeekPlan(db, plan);
  }
  // Next week's plan from Sunday evening, so you can arrange it before Monday.
  const nextMonday = addDays(thisMonday, 7);
  let nextPlan = await loadWeekPlan(db, nextMonday);
  if (nextPlan) nextPlan = normalizePlan(nextPlan);
  if (!nextPlan && nextWeekVisible(now)) {
    nextPlan = await makePlan(nextMonday, nextMonday, true);
    await saveWeekPlan(db, nextPlan);
  }

  if (nextPlan && busy.length) {
    const r = avoidBusyDays(nextPlan, busy, today, doneOn(today));
    if (r.moved.length) {
      nextPlan = r.plan;
      shiftMoves.push(...r.moved);
      await saveWeekPlan(db, nextPlan);
    }
  }

  // Each session's km for a plan's week.
  // The last challenge before a week: how far you walked in it (km), so the next grows gently.
  const prevChallengeKm = (monday: DateKey): number | null => {
    const d = [...goals.keys()].filter((x) => x < monday && goals.get(x)?.meta?.challenge).sort().pop();
    if (!d) return null;
    const g = goals.get(d);
    const v = progressFor(g, d)?.value ?? 0;
    // An any-sport challenge is a time goal: its time as walking km at your pace.
    if (g?.goal?.kind === 'duration') {
      const km = v / (walkingPace(activities) ?? DEFAULT_PACE_S_PER_M) / 1000;
      return km >= 1 ? km : null;
    }
    return v >= 1000 ? v / 1000 : null;
  };
  const splitOf = (p: WeekPlan) => {
    // A swapped session was done another way: it keeps its share of the week.
    const live = p.sessions.filter((x) => !x.dropped || x.swapped);
    return weekSplit(
      p.volume!,
      settings.restDaysPerWeek,
      {
        long: live.some((x) => x.kind === 'long_walk'),
        brisk: live.some((x) => x.kind === 'brisk_walk'),
        backToBack: live.some((x) => x.kind === 'back_to_back'),
        trekDays: live.filter((x) => x.kind === 'trek_day').length,
      },
      settings.event,
      {
        usualKm: usualLongKm(activities, p.week),
        challenge: isChallengeWeek(p.week, p.volume, cycle, settings.challengeMoves),
        prevChallengeKm: prevChallengeKm(p.week),
      },
    );
  };
  /**
   * What the week really asks: its km with the long walk at its weekly size,
   * minus what work days don't ask (the other days don't make it up).
   */
  const weekTargetKm = (p: WeekPlan) => {
    const split = splitOf(p);
    const workDays = busy.filter((d) => d >= p.week && d <= addDays(p.week, 6) && !sessionOn(p, d)).length;
    return Math.round((split.km - workDays * split.regularDayKm * (1 - WORK_DAY)) * 10) / 10;
  };
  /** The long walk's story: weekly (a step over your usual) or this month's challenge. */
  const longNotes = (p: WeekPlan, kind: string): { challenge: boolean; notes: string[] } => {
    if (kind !== 'long_walk') return { challenge: false, notes: [] };
    if (isChallengeWeek(p.week, p.volume, cycle, settings.challengeMoves)) {
      return {
        challenge: true,
        notes: [
          `🏆 Monthly challenge: the month’s big walk (25% over your usual longest walk). Worth 30 XP.${cycle ? ' Placed in the high-energy part of your cycle.' : ''}`,
        ],
      };
    }
    const usual = usualLongKm(activities, p.week);
    return {
      challenge: false,
      notes: usual
        ? [`A step over your usual longest walk (${Math.round(usual * 10) / 10} km). The big one is the monthly challenge, the month’s last week.`]
        : [],
    };
  };
  // Climb targets only when your watch's walks come with elevation (otherwise they couldn't be met).
  const elevationKnown = hasElevationData(activities);
  const usualClimb = typicalClimbPerKm(activities);
  const keyClimb = (x: KeySession, km: number): number | null => {
    if (!elevationKnown || !settings.event?.ascentM || x.kind === 'brisk_walk') return null;
    return x.kind === 'trek_day' ? settings.event.ascentM : longWalkClimb(km, settings.event, usualClimb);
  };
  const keyKm = (x: KeySession, split: ReturnType<typeof splitOf>) =>
    x.kind === 'long_walk'
      ? split.longKm
      : x.kind === 'brisk_walk'
        ? split.briskKm
        : x.kind === 'back_to_back'
          ? split.b2bKm
          : split.trekKm;

  // After a very big day, a key session that only slid onto today (missed earlier) slides on, or is dropped.
  // A rest day agreed with the coach moves today's key session on too.
  const coachRest = settings.coachRestDay?.date === today ? settings.coachRestDay : null;
  const slid = sessionOn(plan, today);
  if (slid && isMovable(slid) && !doneOn(today) && (coachRest || slid.day !== slid.plannedDay)) {
    const y = addDays(today, -1);
    if (coachRest || recoveryAfter(weekKm(activities, y, rf, y), splitOf(plan).regularDayKm)) {
      const to = freeDays(plan, today, true, slid.id)[0];
      plan = to ? moveSession(plan, slid.id, to, today, true) : dropSession(plan, slid.id);
      await saveWeekPlan(db, plan);
    }
  }
  // Today's goal must match the plan: a key session if one is on today, a regular goal otherwise.
  const todaysKey = sessionOn(plan, today);
  const haveKind = todays?.goal?.kind;
  const isKey = (k?: string) => k === 'long_walk' || k === 'brisk_walk' || k === 'intervals';
  const asKey = todays?.meta?.key;
  const planMismatch =
    !!todays &&
    (todaysKey
      ? !(isSessionGoal(todaysKey.kind, haveKind) || asKey === todaysKey.kind)
      : isKey(haveKind) || !!asKey);

  if (todays && (mayReplaceToday || planMismatch)) {
    const doneAlready = todays.goal
      ? progressOf(todays.goal, activitiesOn(today, activities), settings).done
      : false;
    if (!doneAlready) {
      await deleteGoal(db, today);
      goals.delete(today);
      generateFrom = minKey(generateFrom, today);
    }
  }
  const cached = await loadResults(db, start, addDays(recheckFrom, -1));

  const history: DayResult[] = [];
  const recomputed: DayResult[] = [];

  for (const date of start <= today ? dateRange(start, today) : []) {
    let daily = goals.get(date);
    if (!daily && date >= generateFrom) {
      const streakSoFar = computeStreak(history, date, settings.restDaysPerWeek);
      const statuses = streakSoFar.statuses;
      const readiness = source.getNights ? readinessFor(date, nights) : undefined;
      const kind = date === today ? (opts.todayKind ?? pickedToday) : undefined;
      const dayPlan = date >= thisMonday ? plan : await loadWeekPlan(db, mondayOf(date));
      const key = sessionOn(dayPlan, date);
      const volume = dayPlan?.volume;
      if (dayPlan && volume) {
        const split = splitOf(dayPlan);
        const monday = dayPlan.week;
        if (key && key.kind === 'brisk_walk' && settings.heartIntervals && !volume.light) {
          // Heart-health intervals instead of the brisk walk (not on light weeks: those stay easy).
          const past = history.flatMap((h) => (h.goal?.kind === 'intervals' ? [{ date: h.date, level: h.goal.level, done: h.done }] : []));
          const level = nextLevel(past, date);
          const g = intervalsGoal(level);
          const doneHere = past.filter((x) => x.level === level && x.done).length;
          daily = {
            date,
            goal: g,
            planVersion: PLAN_VERSION,
            meta: {
              base: level,
              notes: [
                `💓 Heart-health intervals, step ${level + 1} of ${LEVELS.length}: ${doneHere ? `${doneHere} of ${SESSIONS_PER_LEVEL} done at this step` : `${SESSIONS_PER_LEVEL} sessions at this step, then a small step up`}.`,
                ...volume.notes,
              ],
            },
          };
        } else if (
          key &&
          !settings.event &&
          settings.anySport &&
          (key.kind === 'long_walk' || key.kind === 'brisk_walk')
        ) {
          const isChallenge = longNotes(dayPlan, key.kind).challenge;
          // General health: the key sessions as any sport. Long cardio (time), and intensity (Zone 3+ minutes).
          const g = generateGoal({
            date,
            settings,
            activities,
            history,
            statuses,
            readiness,
            kind: key.kind === 'long_walk' ? 'duration' : 'hr_zone',
            dayKm: keyKm(key, split),
            planNotes: volume.notes,
            light: !!volume.light,
            keyAs: isChallenge ? 'challenge' : key.kind === 'long_walk' ? 'long' : 'intensity',
          });
          daily = {
            ...g,
            meta: { ...(g.meta ?? { base: 0, notes: [] }), key: key.kind, ...(isChallenge ? { challenge: true } : {}) },
          };
        } else if (key) {
          daily = generateKeySession({
            date,
            kind: key.kind,
            feelings,
            settings,
            activities,
            history,
            readiness,
            targetKm: keyKm(key, split),
            ascentM: keyClimb(key, keyKm(key, split)),
            light: !!volume.light,
            weekNotes: [...longNotes(dayPlan, key.kind).notes, ...volume.notes],
            challenge: longNotes(dayPlan, key.kind).challenge,
          });
        } else {
          // Mid-week rebalancing: what's left of the week over the days left.
          // A key session swapped for a ride (and done) counts as its km, not the ride's walk-equivalent.
          // General health: a key session done in any sport counts the same way.
          const creditDay = (x: KeySession) => x.swapped ?? (!settings.event && settings.anySport && !x.dropped ? x.day : undefined);
          const swapCredit = dayPlan.sessions
            .map((x) => [x, creditDay(x)] as const)
            .filter(([, d]) => !!d && d >= monday && d < date && doneOn(d))
            .reduce((t, [x, d]) => t + Math.max(0, keyKm(x, split) - weekKm(activities, d!, rf, d!)), 0);
          const doneKm = weekKm(activities, monday, rf, addDays(date, -1)) + swapCredit;
          const keyAhead = dayPlan.sessions.filter((x) => !x.dropped && x.day >= date);
          const swapped = dayPlan.sessions.find((x) => x.swapped === date);
          const dayKm = rebalancedDayKm({
            plannedDayKm: split.regularDayKm,
            weekKm: weekTargetKm(dayPlan),
            doneKm,
            keyKmLeft: keyAhead.reduce((t, x) => t + keyKm(x, split), 0),
            daysLeft: daysBetween(date, addDays(monday, 6)) + 1,
            keyDaysLeft: keyAhead.length,
            restLeft: streakSoFar.restLeftThisWeek,
          });
          const workDay = busy.includes(date);
          const coachLight = date === today && settings.coachToday?.date === today ? settings.coachToday : null;
          const shareKm =
            Math.round((swapped ? keyKm(swapped, split) : dayKm * (workDay ? WORK_DAY : 1)) * (coachLight ? coachLight.factor : 1) * 10) / 10;
          const planNotes = [
            `This week: ${weekTargetKm(dayPlan)} km (${Math.round(doneKm * 10) / 10} done so far). ${swapped ? `Today: the key session’s ${shareKm} km.` : `Today’s share: ${shareKm} km.`}`,
            ...(workDay ? ['Work day (from your calendar): half a regular day, not made up on other days.'] : []),
            ...(coachLight
              ? [
                  coachLight.factor < 1
                    ? `Lighter today (${Math.round(coachLight.factor * 100)}% of the share), agreed with the coach: ${coachLight.reason}`
                    : `Easy day (zone 2), agreed with the coach: ${coachLight.reason}`,
                ]
              : []),
            ...volume.notes,
          ];
          const yesterday = addDays(date, -1);
          daily = generateGoal({
            date,
            settings,
            activities,
            history,
            statuses,
            readiness,
            kind,
            dayKm: shareKm,
            planNotes,
            recoveryNotes:
              date === today && coachRest
                ? coachRestNotes(coachRest.reason)
                : recoveryAfter(weekKm(activities, yesterday, rf, yesterday), split.regularDayKm),
            // A day the coach adjusted with you is an easy one (zone 2, no boss).
            light: !!volume.light || !!coachLight,
            aerobic: isAerobicPhase(date, settings.event),
            swapFor: swapped?.kind,
          });
        }
      } else {
        daily = key
          ? generateKeySession({ date, kind: key.kind, settings, activities, history, readiness, targetKm: 5, feelings })
          : generateGoal({ date, settings, activities, history, statuses, readiness, kind });
      }
      // Strength twice a week, as part of the goal.
      const coachEased = date === today && settings.coachToday?.date === today;
      const strength = daily.goal && settings.strengthInGoal
        ? strengthFor({
            date,
            doneDays: strengthDays,
            keyKind: key?.kind ?? (daily.goal.kind === 'long_walk' ? 'long_walk' : undefined),
            recovery: !!daily.meta?.recovery,
            light: !!volume?.light || readiness?.level === 'low' || coachEased,
          })
        : null;
      if (strength && daily.meta) {
        daily = {
          ...daily,
          meta: {
            ...daily.meta,
            strength,
            notes: [
              ...daily.meta.notes,
              `💪 Plus ${strength.minutes} min of strength (${FOCUS_NAME[strength.focus].toLowerCase()}): ${strength.minutes < 30 ? 'a lighter day, so shorter. ' : ''}2 a week, part of the goal.`,
            ],
          },
        };
      }
      // Remember which key session today's goal replaced, also when today's goal is redone later.
      const fromSession = date === today ? (switchedFrom ?? todays?.meta?.switchedFrom) : undefined;
      if (fromSession) daily = { ...daily, meta: { ...(daily.meta ?? { base: 0, notes: [] }), switchedFrom: fromSession } };
      await insertGoal(db, daily);
      goals.set(date, daily);
    }
    if (!daily) continue;

    if (date < recheckFrom) {
      const c = cached.get(date);
      if (c) history.push({ date, goal: daily.goal, planVersion: daily.planVersion, meta: daily.meta, ...c });
      continue;
    }

    const p = progressFor(daily, date);
    const result: DayResult = {
      date,
      goal: daily.goal,
      value: p?.value ?? 0,
      done: p?.done ?? false,
      planVersion: daily.planVersion,
      meta: daily.meta,
    };
    history.push(result);
    recomputed.push(result);
  }

  await saveResults(db, recomputed);

  const streak = computeStreak(history, today, settings.restDaysPerWeek);
  const days = new Map<DateKey, DayView>(
    history.map((h) => [
      h.date,
      {
        ...h,
        status: streak.statuses.get(h.date) ?? 'none',
        ...(h.meta?.strength && settings.strengthInGoal
          ? { strengthDone: strengthDone(h.meta.strength, h.date, strengthTicks, activities), strengthTicked: strengthTicks.includes(h.date) }
          : {}),
      },
    ]),
  );

  // Game: XP and level, this month's challenge, achievements (unlocks are stored).
  const xp = totalXp(history, streak.statuses, settings.restDaysPerWeek) + STRENGTH_XP * strengthTotal;
  const lvl = levelFor(xp);
  const month = monthOf(today);
  const kmThisMonth = monthKm(activities, month, settings.rideFactor);
  let target = settings.monthTargets[month];
  const settingsPatch: Partial<Settings> = {};
  if (target == null) target = monthTarget(month, activities, fetchFrom, settings.rideFactor);
  // An aim of N km a day means at least N × days this month.
  if (settings.dailyTargetKm) target = Math.max(target, aimMonthTarget(month, settings.dailyTargetKm));
  if (target !== settings.monthTargets[month]) {
    settingsPatch.monthTargets = { ...settings.monthTargets, [month]: target };
  }
  const avg14 = dailyAverageKm(activities, today, settings.rideFactor);
  const earned = earnedAchievements({
    aimReached: !!settings.dailyTargetKm && avg14 >= settings.dailyTargetKm,
    days: history,
    statuses: streak.statuses,
    longestStreak: streak.longest,
    restDaysPerWeek: settings.restDaysPerWeek,
    level: lvl.level,
    monthKm: kmThisMonth,
    monthTarget: target,
  });
  const newlyUnlocked = earned.filter((id) => !settings.achievements[id]);
  if (newlyUnlocked.length) {
    settingsPatch.achievements = {
      ...settings.achievements,
      ...Object.fromEntries(newlyUnlocked.map((id) => [id, today])),
    };
  }
  if (Object.keys(settingsPatch).length) {
    await saveSettings(db, settingsPatch);
    Object.assign(settings, settingsPatch);
  }

  const todayGoal = goals.get(today)?.goal;
  const todayActivities = activitiesOn(today, activities);
  return {
    game: {
      xp,
      ...lvl,
      month,
      monthKm: kmThisMonth,
      monthTarget: target,
      achievements: settings.achievements,
      newlyUnlocked,
    },
    todayBoss: !!goals.get(today)?.meta?.boss,
    todayChallenge: !!goals.get(today)?.meta?.challenge,
    challenge: {
      weeks: [plan, nextPlan]
        .filter((p): p is WeekPlan => !!p && isChallengeWeek(p.week, p.volume, cycle, settings.challengeMoves))
        .map((p) => p.week),
      thisMonth: challengeWeekOf(today.slice(0, 7), cycle, settings.challengeMoves),
      byCycle: !!cycle,
      next: upcomingChallenges({
        today,
        thisMonday,
        cycle,
        moves: settings.challengeMoves,
        plans: [plan, nextPlan]
          .filter((p): p is WeekPlan => !!p?.volume)
          .map((p) => ({ plan: p, challengeKm: splitOf(p).longKm })),
        estimateKm: cappedLongKm(plan.volume?.km ?? 0, usualLongKm(activities, plan.week), true, prevChallengeKm(addDays(today, 1))),
        paceSPerM: walkingPace(activities) ?? DEFAULT_PACE_S_PER_M,
        doneWeeks: [...new Set(history.filter((h) => h.meta?.challenge && h.done).map((h) => mondayOf(h.date)))],
      }),
      upcoming: (() => {
        const u = upcomingChallenge(thisMonday, cycle, settings.challengeMoves);
        // Done: its long walk is behind you (a challenge goal completed that week).
        const done = history.some(
          (h) => h.date >= u.week && h.date <= addDays(u.week, 6) && h.meta?.challenge && h.done,
        );
        return {
          ...u,
          done,
          moved: !!settings.challengeMoves[u.month],
          periodWeeks: Array.from({ length: CHALLENGE_MOVE_WEEKS + 1 }, (_, i) => addDays(thisMonday, 7 * i)).filter((w) =>
            isPeriodWeek(w, cycle),
          ),
        };
      })(),
    },
    todayRecovery: !!goals.get(today)?.meta?.recovery,
    feelings: Object.fromEntries([...feelings].filter(([d]) => d >= addDays(thisMonday, -7))),
    toRate: sessionToRate([plan, await loadWeekPlan(db, addDays(thisMonday, -7))], today, doneOn, feelings),
    activeTime: (() => {
      const todays = allDayHr.filter((x) => toDateKey(x.t) === today).sort((a, b) => a.t - b.t);
      const gaps = todays.slice(1).map((x, i) => (x.t - todays[i].t) / 1000).sort((a, b) => a - b);
      return {
        thresholdBpm: raisedBpm(settings.maxHr),
        todayS: hrActive[today] ?? null,
        moveTodayS: moveActive[today] ?? null,
        readingsToday: todays.length,
        medianGapS: gaps.length ? Math.round(gaps[Math.floor(gaps.length / 2)]) : null,
      };
    })(),
    busyDays: busy,
    busyWhy,
    hrPeak: (() => {
      const workouts = activities.filter((a) => !a.synthetic);
      const p = sustainedPeak(workouts);
      if (!p) return null;
      const top = Math.max(...workouts.flatMap((a) => a.hr.map((h) => h.bpm)));
      return { bpm: p.bpm, date: toDateKey(new Date(p.at)), top, suggestedMax: suggestedMaxHr(p.bpm, top) };
    })(),
    shiftMoves,
    weather: {
      forecast: forecast.filter((f) => f.date >= today),
      suggestions: weatherSuggestions([plan, nextPlan], forecast, today, doneOn(today), busy).filter(
        (x) => !settings.weatherDismissed.includes(x.key),
      ),
    },
    strength: {
      thisWeek: strengthDaysIn(strengthDays, thisMonday),
      today: strengthDays.includes(today),
      ticked: strengthTicks.includes(today),
      target: settings.strengthInGoal ? (goals.get(today)?.meta?.strength ?? null) : null,
    },
    plan,
    nextPlan,
    week: (() => {
      const doneKm = weekKm(activities, thisMonday, rf, today);
      const volume = plan.volume!;
      return {
        volume,
        split: splitOf(plan),
        doneKm: Math.round(doneKm * 10) / 10,
        targetKm: weekTargetKm(plan),
        heart: { ...heartMinutes(activities, thisMonday, settings.maxHr), target: WHO_WEEKLY_MIN },
        leftKm: Math.max(0, Math.round((weekTargetKm(plan) - doneKm) * 10) / 10),
        lastWeekKm: Math.round(weekKm(activities, addDays(thisMonday, -7), rf) * 10) / 10,
        recentWeeksKm: [4, 3, 2, 1].map((w) => Math.round(weekKm(activities, addDays(thisMonday, -7 * w), rf) * 10) / 10),
        zone2: (() => {
          const aerobic = isAerobicPhase(today, settings.event);
          const pace = walkingPace(activities) ?? 0.72;
          return {
            minutes: zone2Minutes(activities, thisMonday, today, settings.maxHr),
            targetMin: Math.round((volume.km * 1000 * pace * WEEKLY_ZONE2_SHARE) / 60),
            aerobic,
          };
        })(),
        climbM: Math.round(
          activities
            .filter((a) => toDateKey(a.start) >= thisMonday && toDateKey(a.start) <= today)
            .reduce((t, a) => t + (a.ascentM ?? 0), 0),
        ),
        elevationKnown,
      };
    })(),
    cycle: cycle
      ? {
          cycleDays: cycle.cycleDays,
          source: cycle.source,
          periodDays: cycle.periodDays,
          periodSource: cycle.periodSource,
          recentGaps: cycle.gaps.slice(-6),
          lastKnown: cycle.lastKnown,
          knownCount: cycle.knownCount,
          next: nextPeriod(cycle, today),
        }
      : null,
    forwarded: forwarded.moved,
    previews: Object.fromEntries(
      [...plan.sessions, ...(nextPlan?.sessions ?? [])]
        .filter((x) => x.day > today && !x.dropped)
        .map((x) => [
          x.day,
          generateKeySession({
            date: x.day,
            kind: x.kind,
            feelings,
            settings,
            activities,
            history,
            targetKm: keyKm(x, splitOf(x.day >= nextMonday && nextPlan ? nextPlan : plan)),
            ascentM: keyClimb(x, keyKm(x, splitOf(x.day >= nextMonday && nextPlan ? nextPlan : plan))),
            challenge: longNotes(x.day >= nextMonday && nextPlan ? nextPlan : plan, x.kind).challenge,
          }).goal,
        ]),
    ),
    aim: settings.dailyTargetKm
      ? {
          km: settings.dailyTargetKm,
          averageKm: avg14,
          suggestion: aimSuggestion(settings.dailyTargetKm, avg14, today, settings.aimSnoozedUntil),
        }
      : null,
    today,
    todayGoal,
    todayNotes: goals.get(today)?.meta?.notes ?? [],
    todayReadiness: goals.get(today)?.meta?.readiness ?? 'unknown',
    usualTime: usualStartTime(activities, today),
    todayProgress: progressFor(goals.get(today), today),
    todayActivities,
    streak,
    days,
    syncedAt: Date.now(),
  };
}
