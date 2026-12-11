import { createSemaphore } from './semaphore';

/** Una tarea que termina cuando la prueba lo decide. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

describe('createSemaphore', () => {
  it('makes the third task wait until one of the first two ends', async () => {
    const limit = createSemaphore(2);
    const tasks = [deferred(), deferred(), deferred()];
    const started: number[] = [];
    const runs = tasks.map((task, index) =>
      limit(() => {
        started.push(index);
        return task.promise;
      }),
    );
    await settle();
    expect(started).toEqual([0, 1]);

    tasks[0]!.resolve();
    await settle();
    expect(started).toEqual([0, 1, 2]);

    tasks[1]!.resolve();
    tasks[2]!.resolve();
    await Promise.all(runs);
  });

  it('frees the slot when a task fails and passes its error on', async () => {
    const limit = createSemaphore(1);
    const failing = limit(() => Promise.reject(new Error('broken')));
    const next = limit(() => Promise.resolve('ran'));

    await expect(failing).rejects.toThrow('broken');
    await expect(next).resolves.toBe('ran');
  });

  it('never exceeds the limit, also for tasks that arrive as a slot frees', async () => {
    const limit = createSemaphore(2);
    let running = 0;
    let peak = 0;
    const task = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await settle();
      running -= 1;
    };
    const first = [limit(task), limit(task), limit(task)];
    const late = first[0]!.then(() => limit(task));

    await Promise.all([...first, late]);
    expect(peak).toBe(2);
  });
});
