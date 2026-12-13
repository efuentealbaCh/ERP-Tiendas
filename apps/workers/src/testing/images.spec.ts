import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MAILPIT_IMAGE, VALKEY_IMAGE } from './images';

describe('integration test images', () => {
  // Mailpit no está en compose.yaml: no debe existir en producción.
  it.each([
    ['compose.yaml', VALKEY_IMAGE],
    ['compose.dev.yaml', MAILPIT_IMAGE],
    ['compose.local.yaml', MAILPIT_IMAGE],
  ])('%s pins %s too', (file, image) => {
    const compose = readFileSync(
      path.resolve(import.meta.dirname, '../../../..', file),
      'utf8',
    );
    const pinned = [...compose.matchAll(/^\s+image:\s*(\S+)/gm)].map(
      (match) => match[1],
    );
    expect(pinned).toContain(image);
  });
});
