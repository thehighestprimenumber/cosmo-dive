import type { HrSample, HrZone } from './types';

/** Zone lower bounds as a fraction of max heart rate (zone 1 starts at 50%). */
const ZONE_FLOORS = [0.5, 0.6, 0.7, 0.8, 0.9] as const;

/** Samples further apart than this are treated as a gap, not continuous effort. */
const MAX_SAMPLE_GAP_MS = 60_000;

export function estimateMaxHr(age: number): number {
  return Math.round(220 - age);
}

/** 0 means below zone 1. */
export function zoneOf(bpm: number, maxHr: number): 0 | HrZone {
  const pct = bpm / maxHr;
  for (let z = 5; z >= 1; z--) {
    if (pct >= ZONE_FLOORS[z - 1]) return z as HrZone;
  }
  return 0;
}

/** [low, high) bpm for a zone. Zone 5 has no real upper limit. */
export function zoneRange(zone: HrZone, maxHr: number): [number, number] {
  const low = Math.round(ZONE_FLOORS[zone - 1] * maxHr);
  const high = zone === 5 ? maxHr : Math.round(ZONE_FLOORS[zone] * maxHr);
  return [low, high];
}

/**
 * Seconds spent in a zone. Each sample "owns" the time until the next
 * sample, capped at MAX_SAMPLE_GAP_MS so sparse data doesn't inflate totals.
 */
export function secondsInZone(samples: HrSample[], zone: HrZone, maxHr: number): number {
  if (samples.length < 2) return 0;
  const sorted = [...samples].sort((a, b) => a.t - b.t);
  let ms = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const dt = Math.min(sorted[i + 1].t - sorted[i].t, MAX_SAMPLE_GAP_MS);
    if (dt > 0 && zoneOf(sorted[i].bpm, maxHr) === zone) ms += dt;
  }
  return ms / 1000;
}

/**
 * The highest heart rate you held for 2 minutes in a workout: the best
 * 2-minute stretch's lowest reading, so a one-off sensor spike doesn't count.
 * A floor for your real max (an all-out effort goes higher).
 */
export function sustainedPeak(
  activities: { start: number; hr: HrSample[] }[],
  windowMs = 120_000,
): { bpm: number; at: number } | null {
  let best: { bpm: number; at: number } | null = null;
  for (const a of activities) {
    const s = [...a.hr].sort((x, y) => x.t - y.t);
    let j = 0;
    for (let i = 0; i < s.length; i++) {
      if (j < i) j = i;
      while (j + 1 < s.length && s[j + 1].t - s[i].t <= windowMs) j++;
      const span = s[j].t - s[i].t;
      if (span < windowMs * 0.8 || j - i < 3) continue;
      // Gaps inside the stretch break it.
      let ok = true;
      let low = Infinity;
      for (let k = i; k <= j; k++) {
        low = Math.min(low, s[k].bpm);
        if (k > i && s[k].t - s[k - 1].t > MAX_SAMPLE_GAP_MS) ok = false;
      }
      if (ok && (!best || low > best.bpm)) best = { bpm: low, at: s[i].t };
    }
  }
  return best;
}

/**
 * Max heart rate from your data: what you held for 2 minutes plus 5 (a
 * 2-minute stretch stays a little under the true peak), never over the
 * highest single reading.
 */
export function suggestedMaxHr(sustained: number, top: number): number {
  return Math.min(sustained + 5, Math.max(top, sustained));
}
