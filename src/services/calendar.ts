import * as Calendar from 'expo-calendar';
import { busyDaysWhy } from '../domain/shifts';
import type { DateKey, Settings } from '../domain/types';

/** Reads work days from the calendars you picked in Settings. */
export type WorkCalendar = {
  busyDays(from: DateKey, to: DateKey): Promise<DateKey[]>;
  /** The same days, each with the events that made it a work day. */
  busyWhy?(from: DateKey, to: DateKey): Promise<Record<DateKey, string[]>>;
};

export async function hasCalendarAccess(): Promise<boolean> {
  return (await Calendar.getCalendarPermissions().catch(() => null))?.granted ?? false;
}

export async function requestCalendarAccess(): Promise<boolean> {
  return (await Calendar.requestCalendarPermissions().catch(() => null))?.granted ?? false;
}

export async function listCalendars(): Promise<{ id: string; title: string; color?: string }[]> {
  const all = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return all.map((c) => ({ id: c.id, title: c.title, color: c.color }));
}

/** Null when no calendars are picked or access is off: then nothing changes. */
export function workCalendarFor(settings: Settings): WorkCalendar | null {
  if (!settings.workCalendars.length) return null;
  const why = async (from: DateKey, to: DateKey): Promise<Record<DateKey, string[]>> => {
    if (!(await hasCalendarAccess())) return {};
    const start = new Date(from + 'T00:00:00');
    const end = new Date(to + 'T23:59:59');
    const events = await Calendar.listEvents(settings.workCalendars, start, end);
    return busyDaysWhy(
      events.map((e) => ({ start: new Date(e.startDate!), end: new Date(e.endDate!), allDay: !!e.allDay, title: e.title ?? undefined })),
      from,
      to,
    );
  };
  return {
    busyWhy: why,
    async busyDays(from, to) {
      return Object.keys(await why(from, to)).sort();
    },
  };
}

/**
 * Opens your calendar app's "new event" form, filled in (you pick the time and
 * save it). It goes to a calendar you can write to that isn't one of your shift
 * calendars (those would make the day a work day): the primary one if possible.
 */
export async function addEventWithForm(
  ev: { title: string; start: Date; end: Date; notes?: string },
  workCalendars: string[],
): Promise<'opened' | 'no-access' | 'no-calendar'> {
  if (!(await hasCalendarAccess()) && !(await requestCalendarAccess())) return 'no-access';
  const all = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  const writable = all.filter((c) => c.allowsModifications && !workCalendars.includes(c.id));
  const cal = writable.find((c) => c.isPrimary) ?? writable[0];
  if (!cal) return 'no-calendar';
  await cal.addEventWithForm({ title: ev.title, startDate: ev.start, endDate: ev.end, notes: ev.notes });
  return 'opened';
}
