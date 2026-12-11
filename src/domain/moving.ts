/**
 * Time actually walking in a workout, without pauses. Health Connect gives a
 * session's start and end (Samsung's "total duration"); the walking time
 * ("workout duration") leaves out pauses. Two clues, whichever is shorter:
 * - pause segments the watch wrote (Samsung may or may not write them);
 * - the session's distance records: stretches slower than 1.8 km/h are stops.
 * Returns null when neither clue exists (then the whole session counts).
 */
export const STOP_SPEED_MPS = 0.5;

export function movingSeconds(
  start: number,
  end: number,
  pauses: { start: number; end: number }[],
  distances: { start: number; end: number; m: number }[],
): number | null {
  const total = (end - start) / 1000;
  if (total <= 0) return null;
  const clip = (a: number, b: number) => Math.max(0, (Math.min(b, end) - Math.max(a, start)) / 1000);
  const candidates: number[] = [];
  if (pauses.length) candidates.push(total - pauses.reduce((s, p) => s + clip(p.start, p.end), 0));
  // Only fine-grained records say where the stops were (a single record for the whole session doesn't).
  const fine = distances.filter((d) => d.end > d.start && clip(d.start, d.end) > 0);
  if (fine.length >= 3) {
    let moving = 0;
    for (const d of fine) {
      const s = (d.end - d.start) / 1000;
      if (d.m / s >= STOP_SPEED_MPS) moving += clip(d.start, d.end);
    }
    if (moving > 0) candidates.push(moving);
  }
  if (!candidates.length) return null;
  return Math.max(Math.min(total, ...candidates), total * 0.3);
}
