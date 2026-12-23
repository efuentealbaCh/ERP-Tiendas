/** Zona del negocio para lo que no es de un local (auditoría, invitaciones). */
export const BUSINESS_TIMEZONE = 'America/Santiago';

const dateTime = new Intl.DateTimeFormat('es-CL', {
  timeZone: BUSINESS_TIMEZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Fecha y hora de Chile de un instante ISO 8601. */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTime.format(date);
}
