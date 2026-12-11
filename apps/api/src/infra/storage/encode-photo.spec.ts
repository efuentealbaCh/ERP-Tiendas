import sharp from 'sharp';
import { ApiError } from '../../http/api-error';
import { encodePhoto } from './encode-photo';

/** El sharp real, envuelto en un espía: así se sabe si llegó a leer los bytes. */
jest.mock('sharp', () => {
  const actual = jest.requireActual('sharp');
  return Object.assign(jest.fn(actual), actual);
});
const sharpSpy = jest.mocked(sharp);
const realSharp = jest.requireActual<typeof sharp>('sharp');

const RED = { r: 255, g: 0, b: 0 };
const BLUE = { r: 0, g: 0, b: 255 };

function solid(width: number, height: number, background = RED) {
  return realSharp({ create: { width, height, channels: 3, background } });
}

/** Píxeles al azar: no se comprimen, así que un recorte corta datos reales. */
function noise(width: number, height: number) {
  return realSharp({
    create: {
      width,
      height,
      channels: 3,
      background: RED,
      noise: { type: 'gaussian', mean: 128, sigma: 60 },
    },
  });
}

async function rejection(input: Buffer): Promise<ApiError> {
  const error = await encodePhoto(input).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

async function pixel(image: Buffer, x: number, y: number) {
  const { data, info } = await realSharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [...data.subarray(offset, offset + info.channels)];
}

/** Los primeros bytes de un JPEG: pasan la firma. */
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

/** Reemplaza sharp, mientras dure `work`, por una cadena que controla la prueba. */
async function withFakeSharp(
  fake: {
    toBuffer: () => Promise<Buffer>;
    timeout?: (options: object) => void;
  },
  work: () => Promise<void>,
) {
  const pipeline = {
    metadata: () => Promise.resolve({ width: 10, height: 10 }),
    resize: () => pipeline,
    webp: () => pipeline,
    timeout: (options: object) => {
      fake.timeout?.(options);
      return pipeline;
    },
    toBuffer: fake.toBuffer,
  };
  const real = sharpSpy.getMockImplementation()!;
  sharpSpy.mockImplementation(() => pipeline as unknown as sharp.Sharp);
  try {
    await work();
  } finally {
    sharpSpy.mockImplementation(real);
  }
}

beforeEach(() => sharpSpy.mockClear());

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
    const before = await realSharp(input).metadata();
    expect(before.orientation).toBe(6);
    expect(before.exif?.toString('latin1')).toContain('Exif');

    const { full, thumb } = await encodePhoto(input);

    for (const variant of [full, thumb]) {
      const after = await realSharp(variant).metadata();
      expect(after.format).toBe('webp');
      expect(after.exif).toBeUndefined();
      expect(after.xmp).toBeUndefined();
      expect(after.orientation).toBeUndefined();
    }
    await expect(realSharp(full).metadata()).resolves.toMatchObject({
      width: 200,
      height: 400,
    });
    const top = await pixel(full, 100, 50);
    const bottom = await pixel(full, 100, 350);
    expect(top[0]).toBeGreaterThan(200);
    expect(bottom[2]).toBeGreaterThan(200);
  });

  it('keeps the transparency of a PNG', async () => {
    const input = await realSharp({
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
      await expect(realSharp(variant).metadata()).resolves.toMatchObject({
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
    const input = await realSharp(frames, { join: { animated: true } })
      .webp()
      .toBuffer();
    expect((await realSharp(input).metadata()).pages).toBe(2);

    const { full } = await encodePhoto(input);

    const after = await realSharp(full, { pages: -1 }).metadata();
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

      await expect(realSharp(full).metadata()).resolves.toMatchObject({
        width: fullSize[0],
        height: fullSize[1],
      });
      await expect(realSharp(thumb).metadata()).resolves.toMatchObject({
        width: thumbSize[0],
        height: thumbSize[1],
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
    ['a HEIC', Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00', 'latin1')],
    ['another RIFF file', Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt ')],
    ['an empty file', Buffer.alloc(0)],
  ])('rejects %s as `format` without calling sharp', async (_case, input) => {
    const error = await rejection(input);

    expect(error.toBody()).toMatchObject({
      statusCode: 400,
      code: 'INVALID_IMAGE',
      details: { reason: 'format' },
    });
    expect(sharpSpy).not.toHaveBeenCalled();
  });

  it('rejects a truncated JPEG as `unreadable`, without the sharp message', async () => {
    const whole = await noise(600, 600).jpeg().toBuffer();

    const error = await rejection(whole.subarray(0, whole.length / 2));

    expect(error.details).toEqual({ reason: 'unreadable' });
    expect(error.cause).toBeUndefined();
    expect(error.message).not.toMatch(/vips|jpeg|premature/i);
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
  });

  // Un plazo real depende de la velocidad del equipo: aquí sharp es de mentira.
  it('gives each re-encoding 10 seconds and reports a timeout as `unreadable`', async () => {
    const timeout = jest.fn();

    await withFakeSharp(
      { timeout, toBuffer: () => Promise.reject(new Error('timeout: 40%')) },
      async () => {
        await expect(encodePhoto(JPEG_START)).rejects.toMatchObject({
          code: 'INVALID_IMAGE',
          details: { reason: 'unreadable' },
        });
      },
    );

    expect(timeout).toHaveBeenCalledWith({ seconds: 10 });
  });

  it('re-encodes at most two photos at a time', async () => {
    const waiting: Array<() => void> = [];
    const toBuffer = () =>
      new Promise<Buffer>((resolve) =>
        waiting.push(() => resolve(Buffer.from('webp'))),
      );
    const settle = () => new Promise((resolve) => setImmediate(resolve));

    await withFakeSharp({ toBuffer }, async () => {
      let done = 0;
      const runs = [1, 2, 3].map(() =>
        encodePhoto(JPEG_START).then(() => done++),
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
});
