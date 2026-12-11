/** Ejecuta una tarea cuando hay un cupo libre. */
export type Semaphore = <T>(task: () => Promise<T>) => Promise<T>;

/**
 * Limita cuántas tareas corren a la vez en este proceso; las demás esperan su
 * turno en orden de llegada.
 *
 * @param max Cupos simultáneos.
 */
export function createSemaphore(max: number): Semaphore {
  let running = 0;
  const waiting: Array<() => void> = [];

  return async (task) => {
    if (running < max) running += 1;
    // El cupo pasa directo de quien termina a quien espera: `running` no baja,
    // así que una tarea que llega en ese instante no puede colarse.
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running -= 1;
    }
  };
}
