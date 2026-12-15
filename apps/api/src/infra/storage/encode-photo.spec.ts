import { describe, expect, it } from 'bun:test';
import sharp, { type Sharp } from 'sharp';
import { captureLogger } from '../../../test/support/capture-logger';
import { ApiError } from '../../http/api-error';
import { createPhotoEncoder, type OpenImage } from './encode-photo';

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

const encodePhoto = createPhotoEncoder(captureLogger().logger);

function solid(width: number, height: number, background = RED) {
  return sharp({ create: { width, height, channels: 3, background } });
}

async function rejection(
  input: Buffer,
  encode = encodePhoto,
): Promise<ApiError> {
  const error = await encode(input).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

async function pixel(image: Buffer, x: number, y: number) {
  const { data, info } = await sharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [...data.subarray(offset, offset + info.channels)];
}

/** Los primeros bytes de un JPEG: pasan la firma. */
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

/** Un sharp de mentira cuya última etapa decide la prueba. */
function fakeSharp(
  toBuffer: () => Promise<Buffer>,
  onTimeout: (options: object) => void = () => {},
): OpenImage {
  const pipeline = {
    metadata: () => Promise.resolve({ width: 10, height: 10 }),
    resize: () => pipeline,
    webp: () => pipeline,
    timeout: (options: object) => {
      onTimeout(options);
      return pipeline;
    },
    toBuffer,
  };
  return () => pipeline as unknown as Sharp;
}

describe('encodePhoto', () => {
  it('drops EXIF and GPS and applies the orientation', async () => {
    // Mitad izquierda roja, derecha azul; orientación 6 = girar 90° a la derecha.
    const half = await solid(200, 200, BLUE).png().toBuffer();
    const input = await solid(400, 200)
      .composite([{ input: half, left: 200, top: 0 }])
      .withExif({
        IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '33/1 26/1 0/1' },
      })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    const before = await sharp(input).metadata();
    expect(before.orientation).toBe(6);
    expect(before.exif).toBeDefined();

    const { full, thumb } = await encodePhoto(input);

    for (const variant of [full, thumb]) {
      const after = await sharp(variant).metadata();
      expect(after.format).toBe('webp');
      expect(after.exif).toBeUndefined();
      expect(after.xmp).toBeUndefined();
      expect(after.orientation).toBeUndefined();
    }
    expect(await sharp(full).metadata()).toMatchObject({
      width: 200,
      height: 400,
    });
    // Girada de verdad: lo rojo quedó arriba y lo azul abajo.
    const [top, bottom] = [
      await pixel(full, 100, 50),
      await pixel(full, 100, 350),
    ];
    expect(top[0]).toBeGreaterThan(200);
    expect(top[2]).toBeLessThan(60);
    expect(bottom[2]).toBeGreaterThan(200);
    expect(bottom[0]).toBeLessThan(60);
  });

  it('keeps the transparency of a PNG', async () => {
    const input = await sharp({
      create: {
        width: 300,
        height: 300,
        channels: 4,
        background: { ...RED, alpha: 0 },
      },
    })
      .png()
      .toBuffer();

    const { full, thumb } = await encodePhoto(input);

    for (const variant of [full, thumb]) {
      expect(await sharp(variant).metadata()).toMatchObject({
        format: 'webp',
        hasAlpha: true,
      });
      expect((await pixel(variant, 10, 10))[3]).toBe(0);
    }
  });

  it('keeps only the first frame of an animated WebP', async () => {
    const frames = await Promise.all(
      [RED, BLUE].map((color) => solid(64, 64, color).png().toBuffer()),
    );
    const input = await sharp(frames, { join: { animated: true } })
      .webp()
      .toBuffer();
    expect((await sharp(input).metadata()).pages).toBe(2);

    const { full } = await encodePhoto(input);

    const after = await sharp(full, { pages: -1 }).metadata();
    expect(after.pages ?? 1).toBe(1);
    expect(after).toMatchObject({ width: 64, height: 64 });
    expect((await pixel(full, 32, 32))[0]).toBeGreaterThan(200);
  });

  it.each([
    [2000, 1000, [1024, 512], [256, 128]],
    [900, 1800, [512, 1024], [128, 256]],
    [100, 50, [100, 50], [100, 50]],
  ])(
    'fits %i×%i inside 1024 and 256 px without enlarging',
    async (width, height, fullSize, thumbSize) => {
      const { full, thumb } = await encodePhoto(
        await solid(width, height).jpeg().toBuffer(),
      );

      expect(await sharp(full).metadata()).toMatchObject({
        width: fullSize[0]!,
        height: fullSize[1]!,
      });
      expect(await sharp(thumb).metadata()).toMatchObject({
        width: thumbSize[0]!,
        height: thumbSize[1]!,
      });
    },
  );

  it.each([
    ['a GIF', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')],
    [
      'an SVG renamed as a photo',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9"/>'),
    ],
    ['HTML', Buffer.from('<!doctype html><script>alert(1)</script>')],
    ['a PDF', Buffer.from('%PDF-1.7\n1 0 obj\n')],
    ['a HEIC', Buffer.from('\x00\x00\x00\x18ftyp' + 'heic\x00\x00', 'latin1')],
    ['another RIFF file', Buffer.from('RIFF\x24\x00\x00\x00WAVE')],
    ['an empty file', Buffer.alloc(0)],
  ])('rejects %s as `format` without calling sharp', async (_case, input) => {
    let calls = 0;
    const encode = createPhotoEncoder(
      captureLogger().logger,
      (bytes, options) => {
        calls += 1;
        return sharp(bytes, options);
      },
    );

    const error = await rejection(input, encode);

    expect(error.toBody()).toMatchObject({
      statusCode: 400,
      code: 'INVALID_IMAGE',
      details: { reason: 'format' },
    });
    expect(calls).toBe(0);
  });

  it('rejects a truncated JPEG as `unreadable`', async () => {
    // Ruido: no se comprime, así que el recorte corta datos de la imagen.
    const whole = await sharp({
      create: {
        width: 600,
        height: 600,
        channels: 3,
        background: RED,
        noise: { type: 'gaussian', mean: 128, sigma: 60 },
      },
    })
      .jpeg()
      .toBuffer();

    const error = await rejection(whole.subarray(0, whole.length / 2));

    expect(error.details).toEqual({ reason: 'unreadable' });
  });

  it('rejects bytes with only a valid signature as `unreadable`', async () => {
    const error = await rejection(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
    );

    expect(error.details).toEqual({ reason: 'unreadable' });
  });

  it('rejects a 10 000 × 5 000 PNG as `too_many_pixels`', async () => {
    const input = await solid(10_000, 5_000).png().toBuffer();

    const error = await rejection(input);

    expect(error.toBody()).toMatchObject({
      statusCode: 400,
      code: 'INVALID_IMAGE',
      details: { reason: 'too_many_pixels' },
    });
  }, 30_000);

  // Un plazo real depende de la velocidad del equipo: aquí sharp es de mentira.
  it('gives each re-encoding 10 seconds and reports a timeout as `unreadable`', async () => {
    const timeouts: object[] = [];
    const encode = createPhotoEncoder(
      captureLogger().logger,
      fakeSharp(
        () => Promise.reject(new Error('timeout: 40% complete')),
        (options) => timeouts.push(options),
      ),
    );

    const error = await rejection(JPEG_START, encode);

    expect(error.details).toEqual({ reason: 'unreadable' });
    expect(timeouts).toEqual([{ seconds: 10 }]);
  });

  it('logs the class of a sharp error and never its message', async () => {
    const log = captureLogger();
    class DecoderFailure extends Error {
      override readonly name = 'DecoderFailure';
    }
    const encode = createPhotoEncoder(
      log.logger,
      fakeSharp(() =>
        Promise.reject(new DecoderFailure('contenido-privado-del-archivo')),
      ),
    );

    const error = await rejection(JPEG_START, encode);

    expect(log.entries()).toEqual([
      expect.objectContaining({ errorName: 'DecoderFailure' }),
    ]);
    expect(log.output()).not.toContain('contenido-privado');
    expect(error.message).not.toContain('contenido-privado');
    expect(error.cause).toBeUndefined();
  });

  it('re-encodes at most two photos at a time, across encoders', async () => {
    const waiting: Array<() => void> = [];
    const open = fakeSharp(
      () =>
        new Promise<Buffer>((resolve) =>
          waiting.push(() => resolve(Buffer.from('webp'))),
        ),
    );
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const encoders = [1, 2, 3].map(() =>
      createPhotoEncoder(captureLogger().logger, open),
    );

    let done = 0;
    const runs = encoders.map((encode) =>
      encode(JPEG_START).then(() => (done += 1)),
    );
    await settle();
    expect(waiting).toHaveLength(2);

    while (done < 3) {
      waiting.shift()?.();
      await settle();
      expect(waiting.length).toBeLessThanOrEqual(2);
    }
    await Promise.all(runs);
  });
});
