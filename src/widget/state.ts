import { formatKm, formatValue, goalEmoji, goalTitle } from '../domain/format';
import { watchRoutine } from '../domain/strength';
import { COOLDOWN_S, WARMUP_S } from '../domain/intervals';
import { weekSummary } from '../domain/summary';
import { zoneRange } from '../domain/zones';
import { unitOf } from '../domain/units';
import { spokenGoal } from '../domain/spoken';
import type { DateKey, DayStatus, Settings } from '../domain/types';
import type { Snapshot } from '../services/sync';

/**
 * What the home-screen widget (and later the watch Tile) shows. Built from a
 * sync's snapshot and stored, so it can be drawn while the app is closed.
 */
export type WidgetState = {
  /** The day this was built for; an older one means "open the app for today". */
  date: DateKey;
  streak: number;
  level: number;
  emoji: string;
  title: string;
  /** "7.7 of 13 km", "Goal complete!", … */
  detail: string;
  fraction: number;
  done: boolean;
  /** "⛰️ 320 of 600 m" for long walks with a climb. */
  climb: string | null;
  /** "21 of 35 km this week · 14 km left" */
  weekLine: string;
  /** Monday … Sunday. */
  dots: (DayStatus | 'future')[];
  todayIndex: number;
  updatedAt: number;
  /** Brisk walk today (not done yet): the target for the watch's pace guide. */
  pace: { targetSPerKm: number; meters: number } | null;
  /** Today's goal in Spanish, for the watch's voice when a guide starts. */
  spoken: string;
  /** Heart-health intervals today (not done yet): the session for the watch's zone guide, with the zone in bpm. */
  intervals: {
    step: number;
    zone: 3 | 4;
    reps: number;
    workS: number;
    restS: number;
    warmupS: number;
    cooldownS: number;
    lowBpm: number;
    highBpm: number;
  } | null;
  /** Strength & mobility: done today, and the routine for the watch's guided session. */
  strength: { done: boolean; doneThisWeek: number; routine: ReturnType<typeof watchRoutine> };
};

export function widgetStateFrom(snap: Snapshot, settings: Settings): WidgetState {
  const goal = snap.todayGoal;
  const p = snap.todayProgress;
  const summary = weekSummary(snap.streak.statuses, snap.today, settings.restDaysPerWeek, settings.startDate);
  const { volume, doneKm, leftKm } = snap.week;

  let title = 'No goal yet';
  let detail = 'Open Daily Spark to sync';
  if (goal === null) {
    title = 'Rest day';
    detail = 'Your streak is safe today';
  } else if (goal && p) {
    title = goalTitle(goal, settings);
    detail = p.done
      ? `Goal complete! ${formatValue(goal, p.value)}`
      : `${formatValue(goal, p.value)} of ${formatValue(goal, p.target)}`;
  }

  return {
    date: snap.today,
    streak: snap.streak.current,
    level: snap.game.level,
    emoji: goal === undefined ? '🔸' : goalEmoji(goal ?? null),
    title,
    detail,
    fraction: p ? Math.max(0, Math.min(1, p.fraction)) : 0,
    done: !!p?.done,
    climb: p?.ascent ? `⛰️ ${Math.round(p.ascent.value)} of ${p.ascent.target} m` : null,
    weekLine:
      snap.progress && snap.progress.week.unit !== 'km'
        ? `${unitOf(snap.progress.week.unit).format(snap.progress.week.done)} of ${snap.progress.week.target} this week · ${Math.round(snap.progress.week.left)} left`
        : `${formatKm(doneKm * 1000)} of ${formatKm((snap.week.targetKm ?? volume.km) * 1000)} this week · ${formatKm(leftKm * 1000)} left`,
    dots: summary.days.map((d) => d.status),
    strength: { done: snap.strength.today, doneThisWeek: snap.strength.thisWeek.length, routine: watchRoutine() },
    pace: goal && goal.kind === 'brisk_walk' && !p?.done ? { targetSPerKm: goal.paceSPerKm, meters: goal.meters } : null,
    intervals:
      goal && goal.kind === 'intervals' && !p?.done
        ? {
            step: goal.level + 1,
            zone: goal.zone,
            reps: goal.reps,
            workS: goal.workS,
            restS: goal.restS,
            warmupS: WARMUP_S,
            cooldownS: COOLDOWN_S,
            lowBpm: zoneRange(goal.zone, settings.maxHr)[0],
            highBpm: zoneRange(goal.zone, settings.maxHr)[1],
          }
        : null,
    spoken: spokenGoal(goal, settings, p),
    todayIndex: summary.days.findIndex((d) => d.date === snap.today),
    updatedAt: snap.syncedAt,
  };
}

/** Filled and empty parts of the progress bar, as whole-number weights (filled at least 2%, so it shows). */
export function barWeights(fraction: number): [number, number] {
  const filled = Math.min(100, Math.max(2, Math.round(fraction * 100)));
  return [filled, Math.max(0, 100 - filled)];
}
