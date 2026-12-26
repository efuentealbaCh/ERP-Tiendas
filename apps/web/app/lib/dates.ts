/** Días del calendario del local (`IsoDate`) y horas de un instante en su zona. */
import type { IsoDate, IsoDateTime } from '@app/types';

const DAY_MS = 86_400_000;

const calendars = new Map<string, Intl.DateTimeFormat>();

/** El día de hoy en la zona del local. */
export function todayIn(timeZone: string, now = new Date()): IsoDate {
  let calendar = calendars.get(timeZone);
  if (!calendar) {
    // `en-CA` escribe las fechas como `2026-12-23`.
    calendar = new Intl.DateTimeFormat('en-CA', { timeZone });
    calendars.set(timeZone, calendar);
  }
  return calendar.format(now);
}

/** El día del local en que ocurre un instante. */
export const dayOf = (at: IsoDateTime, timeZone: string): IsoDate =>
  todayIn(timeZone, new Date(at));

export const addDays = (day: IsoDate, days: number): IsoDate =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

/** El lunes de la semana de ese día. */
export const mondayOf = (day: IsoDate): IsoDate =>
  addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

/** Lo que llega en la dirección: un día real o nada. */
export function parseDay(value: unknown): IsoDate | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined;
  }
  const time = Date.parse(value);
  return !Number.isNaN(time) &&
    new Date(time).toISOString().slice(0, 10) === value
    ? value
    : undefined;
}

// Un `IsoDate` ya es un día del local: se escribe en UTC para no moverlo.
const dayFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('es-CL', {
    ...options,
    timeZone: 'UTC',
  });
  return (day: IsoDate) => format.format(new Date(day));
};

const longDay = dayFormat({ weekday: 'long', day: 'numeric', month: 'long' });

/** `Miércoles, 23 de diciembre`. */
export const formatLongDay = (day: IsoDate) => {
  const text = longDay(day);
  return text.charAt(0).toLocaleUpperCase('es-CL') + text.slice(1);
};

const shortDay = dayFormat({ day: 'numeric', month: 'short' });

/** `23 dic`. */
export const formatShortDay = (day: IsoDate) =>
  shortDay(day).replace('.', '').replace('-', ' ');

/** `mié`. */
const weekday = dayFormat({ weekday: 'short' });
export const formatWeekday = (day: IsoDate) => weekday(day).replace('.', '');

/** `miércoles`. */
export const formatLongWeekday = dayFormat({ weekday: 'long' });

const month = dayFormat({ month: 'long', year: 'numeric' });
export const formatMonth = (day: IsoDate) => {
  const text = month(day);
  return text.charAt(0).toLocaleUpperCase('es-CL') + text.slice(1);
};

const clocks = new Map<string, Intl.DateTimeFormat>();

/** `09:30`, en la zona del local. */
export function formatTime(at: IsoDateTime, timeZone: string): string {
  let clock = clocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat('es-CL', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    clocks.set(timeZone, clock);
  }
  return clock.format(new Date(at));
}
