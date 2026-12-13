import { describe, expect, it } from 'bun:test';
/**
 * Mailpit guarda todos los correos, con sus enlaces de un solo uso: su puerto
 * existe solo en el stack local (para `pnpm test:web`), atado a 127.0.0.1, y los
 * archivos que van al VPS no lo nombran.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const read = (name: string) =>
  readFileSync(path.resolve(import.meta.dirname, '../../..', name), 'utf8');

/** Las líneas de un servicio: su clave y todo lo que está más adentro. */
function serviceBlock(compose: string, service: string): string[] {
  const lines = compose.split(/\r?\n/);
  const start = lines.indexOf(`  ${service}:`);
  if (start < 0) return [];
  const end = lines.findIndex(
    (line, index) => index > start && /^ {0,2}\S/.test(line),
  );
  return lines.slice(start, end < 0 ? undefined : end);
}

/** Las entradas de `ports:` de esas líneas, sin comillas ni comentarios. */
const portsOf = (block: string[]) =>
  block.flatMap((line) => {
    const entry = /^\s+- '?([\d.:]+)'?(\s+#.*)?$/.exec(line);
    return entry ? [entry[1]!] : [];
  });

describe('Mailpit in Compose', () => {
  it('publishes only its API in the local gate, only on 127.0.0.1', () => {
    const mailpit = serviceBlock(read('compose.local.yaml'), 'mailpit');

    expect(portsOf(mailpit)).toEqual(['127.0.0.1:8025:8025']);
  });

  it.each(['compose.yaml', 'compose.prod.yaml'])(
    '%s, which runs on the VPS, has no Mailpit',
    (file) => {
      const settings = read(file)
        .split(/\r?\n/)
        .filter((line) => !/^\s*#/.test(line))
        .join('\n');

      expect(settings).not.toMatch(/mailpit|8025/i);
    },
  );
});
