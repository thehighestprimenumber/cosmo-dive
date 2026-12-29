/**
 * Score units: each plan focus (strategy) keeps score in its own unit, and
 * everything that shows a week's or month's progress (Week tab, Today, widget,
 * watch, coach) formats it through here without knowing the focus.
 * A new focus with a new unit adds an entry.
 */
export type UnitId = 'km' | 'heart_min';

export type ScoreUnit = {
  id: UnitId;
  emoji: string;
  /** "km", "heart min" */
  short: string;
  /** "kilometres", "heart minutes" */
  long: string;
  /** One line on what counts. */
  explain: string;
  format: (v: number) => string;
};

const round1 = (v: number) => Math.round(v * 10) / 10;

export const UNITS: Record<UnitId, ScoreUnit> = {
  km: {
    id: 'km',
    emoji: '🥾',
    short: 'km',
    long: 'kilometres',
    explain: 'Walking km; rides count at a fraction, dance and other workouts as km at your walking pace.',
    format: (v) => `${round1(v)} km`,
  },
  heart_min: {
    id: 'heart_min',
    emoji: '🫀',
    short: 'heart min',
    long: 'heart minutes',
    explain: 'Any workout: each minute in Zone 2–3 counts 1, in Zone 4–5 counts 2 (WHO). Without heart rate, half its time.',
    format: (v) => `${Math.round(v)} heart min`,
  },
};

export const unitOf = (id: UnitId): ScoreUnit => UNITS[id];

/** Progress in a unit: what the plan asks and what you did. */
export type ScoreProgress = { unit: UnitId; target: number; done: number; left: number };

/** "21 of 35 km · 14 left" */
export function progressLine(p: ScoreProgress): string {
  const u = unitOf(p.unit);
  return `${u.format(p.done)} of ${u.format(p.target)} · ${u.format(p.left)} left`;
}
