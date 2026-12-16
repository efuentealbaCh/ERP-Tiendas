import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createReadGate, startCameraScan } from './camera-scan';

const EAN = '7801234567894';
const OTHER = '7802820005011';

describe('createReadGate', () => {
  it('acepta un código recién en la segunda lectura igual', () => {
    const accept = createReadGate();
    expect(accept([EAN])).toBeNull();
    expect(accept([EAN])).toBe(EAN);
  });

  it('un cuadro sin lectura no interrumpe la secuencia', () => {
    const accept = createReadGate();
    expect(accept([EAN])).toBeNull();
    expect(accept([])).toBeNull();
    expect(accept([EAN])).toBe(EAN);
  });

  it('una lectura inválida en medio no interrumpe la secuencia', () => {
    const accept = createReadGate();
    expect(accept([EAN])).toBeNull();
    expect(accept(['7801234567890'])).toBeNull();
    expect(accept([EAN])).toBe(EAN);
  });

  it('otro código en medio obliga a empezar de nuevo', () => {
    const accept = createReadGate();
    expect(accept([EAN])).toBeNull();
    expect(accept([OTHER])).toBeNull();
    expect(accept([EAN])).toBeNull();
    expect(accept([EAN])).toBe(EAN);
  });

  it('nunca acepta un código con el dígito verificador malo', () => {
    const accept = createReadGate();
    expect(accept(['7801234567890'])).toBeNull();
    expect(accept(['7801234567890'])).toBeNull();
  });

  it('un UPC-A y su EAN-13 cuentan como la misma lectura', () => {
    const accept = createReadGate();
    expect(accept(['036000291452'])).toBeNull();
    expect(accept(['0036000291452'])).toBe('0036000291452');
  });
});

function camera() {
  const stop = vi.fn();
  return { stop, stream: { getTracks: () => [{ stop }] } };
}
const reads = (...frames: string[][]) => {
  let index = 0;
  return async () => frames[index++] ?? [];
};
/** Deja correr las promesas pendientes. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startCameraScan', () => {
  it('entrega el código aceptado y detiene la cámara', async () => {
    const { stop, stream } = camera();
    const onRead = vi.fn();
    startCameraScan({
      open: async () => stream,
      attach: async () => reads([EAN], [EAN]),
      onRead,
      onError: vi.fn(),
      wait: async () => {},
    });

    await vi.waitFor(() => expect(onRead).toHaveBeenCalledWith(EAN));
    expect(stop).toHaveBeenCalledOnce();
  });

  it('al cerrar detiene las pistas', async () => {
    const { stop, stream } = camera();
    let attached = false;
    const close = startCameraScan({
      open: async () => stream,
      attach: async () => {
        attached = true;
        return () => new Promise<string[]>(() => {});
      },
      onRead: vi.fn(),
      onError: vi.fn(),
    });
    await vi.waitFor(() => expect(attached).toBe(true));
    expect(stop).not.toHaveBeenCalled();

    close();

    expect(stop).toHaveBeenCalledOnce();
  });

  it('si se cierra antes de que llegue la cámara, la apaga al llegar', async () => {
    const { stop, stream } = camera();
    let grant = () => {};
    const attach = vi.fn();
    const close = startCameraScan({
      open: () =>
        new Promise<typeof stream>((resolve) => {
          grant = () => resolve(stream);
        }),
      attach,
      onRead: vi.fn(),
      onError: vi.fn(),
    });

    close();
    grant();
    await settle();

    expect(stop).toHaveBeenCalledOnce();
    expect(attach).not.toHaveBeenCalled();
  });

  it('avisa si no hay cámara o se niega el permiso', async () => {
    const denied = new Error('NotAllowedError');
    const onError = vi.fn();
    startCameraScan({
      open: () => Promise.reject(denied),
      attach: vi.fn(),
      onRead: vi.fn(),
      onError,
    });

    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(denied));
  });

  it('un fallo que llega después de cerrar no se avisa', async () => {
    const { stream } = camera();
    let fail = () => {};
    const onError = vi.fn();
    const close = startCameraScan({
      open: async () => stream,
      attach: () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error('play interrumpido'));
        }),
      onRead: vi.fn(),
      onError,
    });
    await settle();

    close();
    fail();
    await settle();

    expect(onError).not.toHaveBeenCalled();
  });

  it('si falla el lector, apaga la cámara antes de avisar', async () => {
    const { stop, stream } = camera();
    const onError = vi.fn(() => expect(stop).toHaveBeenCalledOnce());
    startCameraScan({
      open: async () => stream,
      attach: () => Promise.reject(new Error('wasm')),
      onRead: vi.fn(),
      onError,
    });

    await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce());
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('el lector de la cámara', () => {
  const manifest = (name: string) =>
    JSON.parse(
      readFileSync(
        new URL(`../../node_modules/${name}/package.json`, import.meta.url),
        'utf8',
      ),
    ) as { version: string; dependencies?: Record<string, string> };

  // barcode-detector trae el JS de zxing-wasm empaquetado, y la web sirve el
  // `.wasm` de su propia copia: con versiones distintas la cámara no lee nada.
  it('sirve el .wasm de la misma versión de zxing-wasm que empaqueta barcode-detector', () => {
    expect(manifest('zxing-wasm').version).toBe(
      manifest('barcode-detector').dependencies?.['zxing-wasm'],
    );
  });
});
