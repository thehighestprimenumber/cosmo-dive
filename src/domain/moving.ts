/**
 * Time actually walking in a workout, without pauses. Health Connect gives a
 * session's start and end (Samsung's "total duration"); the walking time
 * ("workout duration") leaves out pauses. Two clues, whichever is shorter:
 * - pause segments the watch wrote (Samsung may or may not write them);
 * - the session's distance records: stretches slower than 1.8 km/h are stops.
 * Returns null when neither clue exists (then the whole session counts).
 */
export const STOP_SPEED_MPS = 0.5;
export const MAX_WALK_MPS = 8 / 3.6;

export function movingSeconds(
  start: number,
  end: number,
  pauses: { start: number; end: number }[],
  distances: { start: number; end: number; m: number; origin?: string }[],
  /** The workout's distance: a walking time that would make it faster than 8 km/h is wrong (records cover only part of it). */
  distanceM?: number | null,
): number | null {
  const total = (end - start) / 1000;
  if (total <= 0) return null;
  const clip = (a: number, b: number) => Math.max(0, (Math.min(b, end) - Math.max(a, start)) / 1000);
  const candidates: number[] = [];
  if (pauses.length) candidates.push(total - pauses.reduce((s, p) => s + clip(p.start, p.end), 0));
  // Several apps (watch, phone…) write overlapping records: use the one with the most (the finest), and
  // count time where it shows you moving once (overlaps merged). A gap in its records is a stop.
  const byOrigin = new Map<string, { start: number; end: number; m: number }[]>();
  for (const d of distances) {
    if (d.end <= d.start || clip(d.start, d.end) <= 0) continue;
    const k = d.origin ?? '';
    byOrigin.set(k, [...(byOrigin.get(k) ?? []), d]);
  }
  const finest = [...byOrigin.values()].sort((a, b) => b.length - a.length)[0];
  // Only fine-grained records say where the stops were (a single record for the whole session doesn't).
  if (finest && finest.length >= 3) {
    const moving = finest
      .filter((d) => d.m / ((d.end - d.start) / 1000) >= STOP_SPEED_MPS)
      .map((d) => [Math.max(d.start, start), Math.min(d.end, end)] as const)
      .sort((a, b) => a[0] - b[0]);
    let sum = 0;
    let curS = -1;
    let curE = -1;
    for (const [s0, e0] of moving) {
      if (s0 > curE) {
        if (curE > curS) sum += (curE - curS) / 1000;
        curS = s0;
        curE = e0;
      } else curE = Math.max(curE, e0);
    }
    if (curE > curS) sum += (curE - curS) / 1000;
    if (sum > 0 && !(distanceM && distanceM / sum > MAX_WALK_MPS)) candidates.push(sum);
  }
  if (!candidates.length) return null;
  return Math.max(Math.min(total, ...candidates), total * 0.3);
}
