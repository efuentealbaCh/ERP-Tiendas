/**
 * Cambiar la imagen de algo (la foto de un ítem o el logo) sin dejar objetos
 * sobrantes en Garage. Diseño: docs/design/phase-2.md, 10.3 y 10.5.
 */
import { Effect } from 'effect';
import type { ApiError } from '../../http/api-error';
import type { Logger } from '../logger/logger';
import { newMediaKey, type MediaStorage } from './media-storage';

/** Lo que devuelve la transacción que cambió la clave de la imagen. */
export interface ImageChange<A> {
  /** La clave que había antes del cambio; `null` si no había imagen. */
  readonly previous: string | null;
  readonly value: A;
}

export function imageChanges(media: MediaStorage['Service'], logger: Logger) {
  /** Mejor esfuerzo: un borrado que falla deja sus objetos huérfanos. */
  const discard = (key: string) =>
    media
      .deletePhoto(key)
      .pipe(
        Effect.catch(() =>
          Effect.sync(() =>
            logger.warn({ key }, 'Image objects left orphaned'),
          ),
        ),
      );

  /**
   * `commit` es la transacción que guarda la clave. Al confirmar, borra la
   * imagen anterior; después de confirmar y no antes, porque otra escritura
   * puede haberla cambiado.
   */
  const remove = <A, E>(commit: Effect.Effect<ImageChange<A>, E>) =>
    Effect.gen(function* () {
      const { previous, value } = yield* commit;
      if (previous !== null) yield* discard(previous);
      return value;
    });

  /**
   * Vuelve a codificar `image`, la sube con una clave nueva bajo `prefix` y llama a
   * `commit` con esa clave. Si la transacción falla, borra lo recién subido.
   * Falla además con 400 `INVALID_IMAGE` o 503 `SERVICE_UNAVAILABLE`, antes de
   * llamar a `commit`.
   */
  const replace = <A, E>(options: {
    readonly prefix: string;
    readonly image: Buffer;
    readonly commit: (key: string) => Effect.Effect<ImageChange<A>, E>;
  }): Effect.Effect<A, E | ApiError> =>
    Effect.gen(function* () {
      // Antes de abrir la transacción: no se codifica con el negocio bloqueado.
      const variants = yield* media.encodePhoto(options.image);
      const key = newMediaKey(options.prefix);
      yield* media.putPhoto(key, variants);
      return yield* remove(
        options.commit(key).pipe(Effect.onError(() => discard(key))),
      );
    });

  return { replace, remove };
}
