import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { GARAGE_IMAGE, POSTGRES_IMAGE, VALKEY_IMAGE } from './images';

describe('integration test images', () => {
  const compose = readFileSync(
    path.resolve(import.meta.dirname, '../../../../compose.yaml'),
    'utf8',
  );

  it.each([POSTGRES_IMAGE, VALKEY_IMAGE, GARAGE_IMAGE])(
    'compose.yaml pins %s too',
    (image) => {
      const pinned = [...compose.matchAll(/^\s+image:\s*(\S+)/gm)].map(
        (match) => match[1],
      );
      expect(pinned).toContain(image);
    },
  );
});
