import { addDays, daysBetween, mondayOf } from './dates';
import type { CycleInfo } from './cycle';
import type { WeekPlan } from './plan';
import type { DateKey } from './types';
import { isChallengeWeek } from './volume';

/**
 * The monthly challenges coming up, with a day and a size, so you can block
 * the time early. Weeks with a plan (this one and next) give the real day and
 * km; later ones are estimates: your usual long-walk weekday and the current
 * challenge size.
 */
export type UpcomingChallenge = {
  week: DateKey;
  day: DateKey;
  km: number;
  /** Walking time at your pace, rounded up to 15 minutes. */
  minutes: number;
  /** From a real plan (this week or next) rather than an estimate. */
  confirmed: boolean;
};

export function upcomingChallenges(i: {
  today: DateKey;
  thisMonday: DateKey;
  cycle: CycleInfo | null;
  moves: Record<string, DateKey>;
  /** This week's and next week's plans (when made), and each one's challenge km. */
  plans: { plan: WeekPlan; challengeKm: number }[];
  /** The challenge size for weeks without a plan yet (the current 30% share). */
  estimateKm: number;
  /** Your walking pace, seconds per metre. */
  paceSPerM: number;
  /** Which challenges are already done (their weeks). */
  doneWeeks: DateKey[];
  count?: number;
  weeksAhead?: number;
}): UpcomingChallenge[] {
  const out: UpcomingChallenge[] = [];
  const longDay = (p: WeekPlan) => p.sessions.find((s) => s.kind === 'long_walk' && !s.dropped);
  // Your usual long-walk weekday: from this week's plan, else Saturday.
  const usual = i.plans.map((x) => longDay(x.plan)).find(Boolean);
  const weekday = usual ? daysBetween(mondayOf(usual.plannedDay), usual.plannedDay) : 5;
  for (let n = 0, w = i.thisMonday; n < (i.weeksAhead ?? 20) && out.length < (i.count ?? 3); n++, w = addDays(w, 7)) {
    if (i.doneWeeks.includes(w)) continue;
    const known = i.plans.find((x) => x.plan.week === w);
    if (!isChallengeWeek(w, known?.plan.volume ?? null, i.cycle, i.moves)) continue;
    const session = known && longDay(known.plan);
    if (known && !session) continue; // that week has no long walk (e.g. dropped)
    const day = session?.day ?? addDays(w, weekday);
    if (day < i.today) continue;
    const km = Math.round((known ? known.challengeKm : i.estimateKm) * 10) / 10;
    out.push({ week: w, day, km, minutes: Math.ceil((km * 1000 * i.paceSPerM) / 60 / 15) * 15, confirmed: !!known });
  }
  return out;
}
