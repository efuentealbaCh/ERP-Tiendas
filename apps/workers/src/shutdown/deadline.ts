/**
 * Espera a `promise` como máximo `timeoutMs`.
 *
 * @returns `true` si terminó a tiempo (bien o con error) y `false` si se agotó
 * el plazo. Nunca rechaza: quien necesite el error debe capturarlo en `promise`.
 */
export async function settlesWithin(
  promise: Promise<unknown>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const settled = promise.then(
    () => true,
    () => true,
  );
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([settled, expired]);
  } finally {
    clearTimeout(timer);
  }
}
