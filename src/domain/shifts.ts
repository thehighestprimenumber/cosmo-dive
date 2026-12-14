import { addDays, startOfDay, toDateKey } from './dates';
import type { DateKey } from './types';

/**
 * Work days from your calendar: a day with 6+ hours of events in the
 * calendars you chose (an overnight shift counts for each day it covers),
 * or an all-day event in them.
 */
export const BUSY_HOURS = 6;

export type CalendarEvent = { start: Date; end: Date; allDay: boolean; title?: string };

export function busyDaysFrom(events: CalendarEvent[], from: DateKey, to: DateKey): DateKey[] {
  return Object.keys(busyDaysWhy(events, from, to)).sort();
}

/** Each work day with the events that made it one (title and time), so you can see why. */
export function busyDaysWhy(events: CalendarEvent[], from: DateKey, to: DateKey): Record<DateKey, string[]> {
  const hours = new Map<DateKey, number>();
  const busy = new Set<DateKey>();
  const why = new Map<DateKey, string[]>();
  const hm = (t: Date) => `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  const note = (d: DateKey, s: string) => why.set(d, [...(why.get(d) ?? []), s]);
  for (const e of events) {
    if (!(e.end > e.start)) continue;
    if (e.allDay) {
      // All-day events end at midnight after their last day (in the calendar's day terms). Android
      // stores them at UTC midnight: read in Argentina (UTC−3) that's 21:00 the day before, which
      // made the day before a work day. Use the UTC date when the time is UTC midnight.
      const day = (t: Date) => (t.getUTCHours() === 0 && t.getUTCMinutes() === 0 ? t.toISOString().slice(0, 10) : toDateKey(t.getTime()));
      const first = day(e.start);
      const end = day(e.end);
      for (let d = first; d < end || d === first; d = addDays(d, 1)) {
        busy.add(d);
        note(d, `${e.title || 'event'} (all day)`);
      }
      continue;
    }
    for (let d = toDateKey(e.start.getTime()); d <= toDateKey(e.end.getTime() - 1); d = addDays(d, 1)) {
      const dayStart = startOfDay(d).getTime();
      const dayEnd = startOfDay(addDays(d, 1)).getTime();
      const overlap = Math.min(e.end.getTime(), dayEnd) - Math.max(e.start.getTime(), dayStart);
      if (overlap > 0) {
        hours.set(d, (hours.get(d) ?? 0) + overlap / 3_600_000);
        note(d, `${e.title || 'event'} (${toDateKey(e.start.getTime()) === d ? hm(e.start) : 'from the day before'}–${toDateKey(e.end.getTime() - 1) === d ? hm(e.end) : 'next day'})`);
      }
    }
  }
  for (const [d, h] of hours) if (h >= BUSY_HOURS) busy.add(d);
  return Object.fromEntries([...busy].filter((d) => d >= from && d <= to).sort().map((d) => [d, why.get(d) ?? []]));
}
