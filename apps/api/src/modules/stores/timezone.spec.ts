import { describe, expect, it } from 'bun:test';
import { parseTimezone } from './timezone';

describe('parseTimezone', () => {
  it.each([
    'America/Santiago',
    'America/Punta_Arenas',
    'Pacific/Easter',
    'America/Argentina/Buenos_Aires',
    'Etc/GMT+3',
    'UTC',
  ])('accepts %s', (zone) => {
    expect(parseTimezone(zone)).toBe(zone);
  });

  it('fixes the case', () => {
    expect(parseTimezone('america/santiago')).toBe('America/Santiago');
  });

  it('keeps a valid alias as written, not as the library renames it', () => {
    expect(parseTimezone('Asia/Kolkata')).toBe('Asia/Kolkata');
  });

  it.each([
    '',
    'Santiago',
    'America/Nowhere',
    '+03:00',
    '-0400',
    'GMT-3',
    'EST',
    ' America/Santiago',
    'America/Santiago; DROP TABLE stores',
  ])('rejects "%s"', (zone) => {
    expect(parseTimezone(zone)).toBeNull();
  });
});
