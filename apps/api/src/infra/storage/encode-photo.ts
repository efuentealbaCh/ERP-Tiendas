/**
 * Convierte una imagen que subió una persona en las dos variantes WebP que se
 * publican. Lo que entra no es de fiar: solo sale lo que sharp recodificó, sin
 * ningún metadato del original. Diseño: docs/design/phase-2.md, 10.2.
 */
import sharp from 'sharp';
import { apiError, type ApiError } from '../../http/api-error';
import { createSemaphore } from './semaphore';

const MAX_INPUT_PIXELS = 40_000_000;
const TIMEOUT_SECONDS = 10;
const WEBP_QUALITY = 80;
/** Lado mayor de cada variante, en píxeles. Nunca se agranda. */
const FULL_SIZE = 1024;
const THUMB_SIZE = 256;

// Cada foto se procesa una sola vez: la caché de libvips solo ocuparía memoria.
sharp.cache(false);
/** Recodificar gasta mucha CPU y memoria: como mucho dos a la vez por proceso. */
const encodingSlots = createSemaphore(2);

export interface PhotoVariants {
  /** WebP de hasta 256 px de lado mayor. */
  readonly thumb: Buffer;
  /** WebP de hasta 1024 px de lado mayor. */
  readonly full: Buffer;
}

export type InvalidImageReason = 'format' | 'unreadable' | 'too_many_pixels';

const MESSAGES: Record<InvalidImageReason, string> = {
  format: 'La imagen debe ser JPEG, PNG o WebP.',
  unreadable: 'No pudimos leer la imagen. Prueba con otro archivo.',
  too_many_pixels:
    'La imagen es demasiado grande: el máximo son 40 megapíxeles.',
};

function invalidImage(reason: InvalidImageReason): ApiError {
  return apiError(400, 'INVALID_IMAGE', MESSAGES[reason], { reason });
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

/** Reduce la imagen para que quepa en `size` × `size` y la escribe como WebP. */
function toWebp(input: Buffer, size: number): Promise<Buffer> {
  return sharp(input, { ...DECODING, limitInputPixels: MAX_INPUT_PIXELS })
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: WEBP_QUALITY })
    .timeout({ seconds: TIMEOUT_SECONDS })
    .toBuffer();
}

async function encode(input: Buffer): Promise<PhotoVariants> {
  // El error de sharp no se conserva ni como `cause`: su mensaje puede repetir
  // contenido del archivo y terminaría en el log.
  const unreadable = (): never => {
    throw invalidImage('unreadable');
  };
  // Solo lee la cabecera. Sin límite aquí, para distinguir «demasiado grande»
  // de «dañada» sin depender del texto del error.
  const { width, height } = await sharp(input, {
    ...DECODING,
    limitInputPixels: false,
  })
    .metadata()
    .catch(unreadable);
  if (width * height > MAX_INPUT_PIXELS) {
    throw invalidImage('too_many_pixels');
  }

  const full = await toWebp(input, FULL_SIZE).catch(unreadable);
  // La miniatura sale de la variante ya reducida: no se decodifica dos veces
  // una foto de 40 megapíxeles.
  const thumb = await toWebp(full, THUMB_SIZE).catch(unreadable);
  return { thumb, full };
}

/**
 * Recodifica una foto (JPEG, PNG o WebP) en sus variantes WebP, ya girada según
 * su orientación, con la transparencia y sin metadatos (EXIF, GPS). De un WebP
 * animado queda el primer cuadro. Sirve para las fotos del catálogo y, más
 * adelante, para el logo del negocio.
 *
 * @param input Bytes tal como llegaron.
 * @throws {ApiError} 400 `INVALID_IMAGE` con `details.reason`: `format` (no es
 *   uno de esos tres formatos), `too_many_pixels` (más de 40 MP) o
 *   `unreadable` (dañada o tardó demasiado).
 */
export async function encodePhoto(input: Buffer): Promise<PhotoVariants> {
  // Antes de sharp: un SVG o un PDF nunca llega a su intérprete.
  if (!hasPhotoSignature(input)) throw invalidImage('format');
  return encodingSlots(() => encode(input));
}
