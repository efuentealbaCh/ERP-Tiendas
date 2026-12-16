/**
 * Convierte una imagen que subió una persona en las dos variantes WebP que se
 * publican. Lo que entra no es de fiar: solo sale lo que sharp volvió a codificar,
 * sin ningún metadato del original. Diseño: docs/design/phase-2.md, 10.2.
 */
import type { InvalidImageDetails } from '@app/types';
import sharp, { type Sharp, type SharpOptions } from 'sharp';
import { apiError, type ApiError } from '../../http/api-error';
import type { Logger } from '../logger/logger';
import { createSemaphore } from './semaphore';

const MAX_INPUT_PIXELS = 40_000_000;
const TIMEOUT_SECONDS = 10;
const WEBP_QUALITY = 80;
/** Lado mayor de cada variante, en píxeles. Nunca se agranda. */
const FULL_SIZE = 1024;
const THUMB_SIZE = 256;

// Cada foto se procesa una sola vez: la caché de libvips solo ocuparía memoria.
sharp.cache(false);
/** Codificar gasta mucha CPU y memoria: como mucho dos a la vez por proceso. */
const encodingSlots = createSemaphore(2);

export interface PhotoVariants {
  /** WebP de hasta 256 px de lado mayor. */
  readonly thumb: Buffer;
  /** WebP de hasta 1024 px de lado mayor. */
  readonly full: Buffer;
}

type Reason = InvalidImageDetails['reason'];

const MESSAGES: Record<Reason, string> = {
  format: 'La imagen debe ser JPEG, PNG o WebP.',
  unreadable: 'No pudimos leer la imagen. Prueba con otro archivo.',
  too_many_pixels:
    'La imagen es demasiado grande: el máximo son 40 millones de píxeles.',
};

function invalidImage(reason: Reason): ApiError {
  return apiError(400, 'INVALID_IMAGE', MESSAGES[reason], {
    reason,
  } satisfies InvalidImageDetails);
}

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** Mira los primeros bytes: el nombre y el tipo declarados no cuentan. */
function hasPhotoSignature(input: Buffer): boolean {
  const startsWith = (signature: Buffer) =>
    input.subarray(0, signature.length).equals(signature);
  return (
    startsWith(JPEG_SIGNATURE) ||
    startsWith(PNG_SIGNATURE) ||
    (input.toString('latin1', 0, 4) === 'RIFF' &&
      input.toString('latin1', 8, 12) === 'WEBP')
  );
}

/** `failOn: 'warning'` rechaza archivos dañados; `pages: 1`, solo un cuadro. */
const DECODING = { failOn: 'warning', autoOrient: true, pages: 1 } as const;

/** Cómo se abre una imagen. Las pruebas lo cambian para espiar a sharp. */
export type OpenImage = (input: Buffer, options: SharpOptions) => Sharp;

/**
 * Crea la función que convierte una foto (JPEG, PNG o WebP) en sus variantes
 * WebP: girada según su orientación, con la transparencia, sin metadatos (EXIF,
 * GPS) y, de un WebP animado, solo el primer cuadro.
 *
 * La función rechaza con 400 `INVALID_IMAGE` y `details.reason`: `format` (no es
 * uno de esos tres formatos), `too_many_pixels` (más de 40 MP) o `unreadable`
 * (dañada o tardó demasiado).
 */
export function createPhotoEncoder(
  logger: Logger,
  open: OpenImage = sharp,
): (input: Buffer) => Promise<PhotoVariants> {
  // Del error solo sale su clase, ni siquiera como `cause`: el mensaje puede
  // repetir contenido del archivo.
  const unreadable = (error: unknown): never => {
    logger.info(
      { errorName: error instanceof Error ? error.name : typeof error },
      'Photo could not be decoded',
    );
    throw invalidImage('unreadable');
  };

  const toWebp = (input: Buffer, size: number): Promise<Buffer> =>
    open(input, { ...DECODING, limitInputPixels: MAX_INPUT_PIXELS })
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .timeout({ seconds: TIMEOUT_SECONDS })
      .toBuffer();

  const encode = async (input: Buffer): Promise<PhotoVariants> => {
    // Solo lee la cabecera. Sin límite aquí, para distinguir «demasiado grande»
    // de «dañada» sin depender del texto del error.
    const { width, height } = await open(input, {
      ...DECODING,
      limitInputPixels: false,
    })
      .metadata()
      .catch(unreadable);
    if (width * height > MAX_INPUT_PIXELS)
      throw invalidImage('too_many_pixels');

    const full = await toWebp(input, FULL_SIZE).catch(unreadable);
    // La miniatura sale de la variante ya reducida: no se decodifica dos veces
    // una foto de 40 MP.
    const thumb = await toWebp(full, THUMB_SIZE).catch(unreadable);
    return { thumb, full };
  };

  return async (input) => {
    // Antes de sharp: un SVG o un PDF nunca llega a su intérprete.
    if (!hasPhotoSignature(input)) throw invalidImage('format');
    return encodingSlots(() => encode(input));
  };
}
