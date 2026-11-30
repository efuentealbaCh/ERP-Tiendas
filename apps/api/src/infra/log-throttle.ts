/**
 * Para avisos que se repiten mientras dura una caída.
 *
 * @returns Una función que dice si ya toca volver a escribir el aviso de `key`:
 * la primera vez y luego como mucho una vez por `intervalMs`.
 */
export function createLogThrottle(
  intervalMs: number,
  now: () => number = Date.now,
): (key: string) => boolean {
  const last = new Map<string, number>();
  return (key) => {
    const at = now();
    const previous = last.get(key);
    if (previous !== undefined && at - previous < intervalMs) return false;
    last.set(key, at);
    return true;
  };
}
