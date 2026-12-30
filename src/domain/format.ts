import { sessionSeconds } from './intervals';
import { FOCUS_NAME } from './strength';
import type { GoalSpec, Settings } from './types';
import { zoneRange } from './zones';

export function formatKm(m: number): string {
  const km = m / 1000;
  return `${km % 1 === 0 ? km.toFixed(0) : km.toFixed(1)} km`;
}

export function formatMinutes(s: number): string {
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** e.g. "Walk 5 km (or ride 15 km)", "Move for 40 min", "20 min in Zone 2+". */
export function goalTitle(goal: GoalSpec, settings: Pick<Settings, 'rideFactor'>): string {
  switch (goal.kind) {
    case 'distance': {
      const walk = formatKm(goal.meters);
      const ride = formatKm(goal.meters * settings.rideFactor);
      return goal.suggestedSport === 'ride'
        ? `Ride ${ride} (or walk ${walk})`
        : `Walk ${walk} (or ride ${ride})`;
    }
    case 'duration':
      return `Move for ${formatMinutes(goal.seconds)}`;
    case 'hr_zone':
      return `${formatMinutes(goal.seconds)} in Zone ${goal.zone}+`;
    case 'heart_minutes':
      return `${goal.minutes} heart minutes`;
    case 'long_walk':
      return goal.ascentM
        ? `Long walk: ${formatKm(goal.meters)} with ${goal.ascentM} m of climb`
        : `Long walk: ${formatKm(goal.meters)} in one go`;
    case 'brisk_walk':
      return `Brisk walk: ${formatKm(goal.meters)} at ${formatSpeed(goal.paceSPerKm)} or faster (~${formatMinutes(briskSeconds(goal))})`;
    case 'strength':
      return `${formatMinutes(goal.minutes * 60)} of strength: ${FOCUS_NAME[goal.focus].toLowerCase()}`;
    case 'intervals':
      return `Intervals: ${goal.reps} × ${formatMinutes(goal.workS)} in Zone ${goal.zone} (~${formatMinutes(sessionSeconds(goal))})`;
  }
}

/** About how long a brisk walk takes at its target speed, rounded up to 5 minutes. */
export function briskSeconds(goal: { meters: number; paceSPerKm: number }): number {
  return Math.ceil((goal.meters / 1000) * goal.paceSPerKm / 300) * 300;
}

/** The distance a goal asks you to walk (for the route map), or null for time and heart-rate goals. */
export function walkMeters(goal: GoalSpec | null | undefined): number | null {
  return goal && (goal.kind === 'distance' || goal.kind === 'long_walk' || goal.kind === 'brisk_walk') ? goal.meters : null;
}

/** Seconds per km → "10:30 min/km". */
export function formatPace(sPerKm: number): string {
  const total = Math.round(sPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} min/km`;
}

/** Seconds per km → "4.7 km/h" (what Galaxy watches show during a walk). */
export function formatSpeed(sPerKm: number): string {
  return `${(Math.floor((3600 / sPerKm) * 10) / 10).toFixed(1)} km/h`;
}

export function goalSubtitle(goal: GoalSpec, settings: Pick<Settings, 'maxHr'>): string {
  switch (goal.kind) {
    case 'distance':
      return 'Walks, runs and rides today add up (other sports count for time goals).';
    case 'duration':
      return 'Any exercise counts: recorded workouts, plus time with your heart rate up (zone 2+) outside them.';
    case 'hr_zone': {
      const [lo] = zoneRange(goal.zone, settings.maxHr);
      return `Heart rate at ${lo}+ bpm (Zone ${goal.zone} or higher) during any exercise.`;
    }
    case 'heart_minutes': {
      const [z2] = zoneRange(2, settings.maxHr);
      const [z4] = zoneRange(4, settings.maxHr);
      return `Any workout: each minute at ${z2}+ bpm counts 1, at ${z4}+ bpm counts 2 (WHO). A workout without heart rate counts half its time.`;
    }
    case 'long_walk':
      return 'This week’s key session: one walk, hike or run, not several added up.';
    case 'brisk_walk':
      return `This week’s key session: walks at this average speed or faster add up (${formatPace(goal.paceSPerKm)}).`;
    case 'intervals': {
      const [lo] = zoneRange(goal.zone, settings.maxHr);
      return `10 min easy, then ${goal.reps} × ${formatMinutes(goal.workS)} at ${lo}+ bpm (Zone ${goal.zone}: walk fast, uphill or stairs, or jog) with ${formatMinutes(goal.restS)} easy between, 5 min easy to finish. Any workout counts; the watch can guide you.`;
    }
    case 'strength':
      return 'Today’s goal is strength (no cardio needed). Any app or the watch’s guided session; a strength workout in Health Connect or a tick on Today completes it.';
  }
}

/** Progress value in the goal's own unit, e.g. "2.3 km" or "14 min". */
export function formatValue(goal: GoalSpec, value: number): string {
  return goal.kind === 'distance' || goal.kind === 'long_walk' || goal.kind === 'brisk_walk'
    ? formatKm(value)
    : goal.kind === 'heart_minutes'
      ? `${Math.round(value)} heart min`
      : formatMinutes(value);
}

export function goalEmoji(goal: GoalSpec | null): string {
  if (!goal) return '😴';
  return { distance: '📏', duration: '⏱️', hr_zone: '❤️', heart_minutes: '🫀', long_walk: '🥾', brisk_walk: '⚡', intervals: '💓', strength: '💪' }[goal.kind];
}
