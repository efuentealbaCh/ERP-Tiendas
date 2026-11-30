/**
 * Espera una promesa con plazo máximo. No cancela el trabajo: solo deja de
 * esperarlo.
 *
 * @param what Descripción usada en el error.
 * @throws Si la promesa no se resuelve en `timeoutMs`, o su propio error.
 */
export async function withDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  what: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${what} took more than ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
