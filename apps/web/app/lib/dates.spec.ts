import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOf,
  formatLongDay,
  formatTime,
  mondayOf,
  parseDay,
} from './dates';

const ZONE = 'America/Santiago';

describe('días del local', () => {
  it('ubica un instante en el día del local, no en el de UTC', () => {
    expect(dayOf('2026-12-24T01:30:00.000Z', ZONE)).toBe('2026-12-23');
    expect(formatTime('2026-12-24T01:30:00.000Z', ZONE)).toBe('22:30');
  });

  it('cruza meses y cambios de hora', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    // En Chile el reloj cambia el 5 de septiembre de 2026.
    expect(addDays('2026-09-05', 1)).toBe('2026-09-06');
  });

  it.each([
    ['2026-12-21', '2026-12-21'],
    ['2026-12-23', '2026-12-21'],
    ['2026-12-27', '2026-12-21'],
  ])('el lunes de la semana del %s es el %s', (day, monday) => {
    expect(mondayOf(day)).toBe(monday);
  });

  it.each(['2026-02-30', '2026-1-1', 'hoy', '', null, 5])(
    'descarta %s como día',
    (value) => {
      expect(parseDay(value)).toBeUndefined();
    },
  );

  it('escribe el día completo con mayúscula inicial', () => {
    expect(formatLongDay('2026-12-23')).toBe('Miércoles, 23 de diciembre');
  });
});
