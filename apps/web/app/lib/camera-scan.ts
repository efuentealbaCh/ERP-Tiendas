/**
 * Lectura de códigos de barras con la cámara (diseño de la fase 2, 12.1), sin
 * nada de React: `components/barcode-scanner.tsx` la conecta a la pantalla.
 */
import { normalizeBarcode } from '@app/utils';

/** Solo con HTTPS (o `localhost`) y un navegador que sepa abrir la cámara. */
export function cameraAvailable(): boolean {
  return (
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

/**
 * Decide cuándo una lectura es confiable: un código válido leído igual dos
 * veces seguidas. Un cuadro sin lectura no interrumpe; uno con otro código sí.
 *
 * @returns Una función que recibe lo leído en un cuadro y entrega el texto
 * aceptado, o `null` mientras no haya uno.
 */
export function createReadGate() {
  let previous: string | null = null;
  return (readings: readonly string[]): string | null => {
    for (const reading of readings) {
      const code = normalizeBarcode(reading);
      if (code === null) continue;
      if (code === previous) return reading.trim();
      previous = code;
      return null;
    }
    return null;
  };
}

export interface CameraDeps<
  Stream extends { getTracks(): { stop(): void }[] },
> {
  /** Pide la cámara trasera; rechaza si no hay o si se niega el permiso. */
  open: () => Promise<Stream>;
  /** Muestra la cámara y entrega con qué leer un cuadro. */
  attach: (stream: Stream) => Promise<() => Promise<readonly string[]>>;
  onRead: (text: string) => void;
  onError: (error: unknown) => void;
  /** Pausa entre cuadros; se reemplaza en las pruebas. */
  wait?: () => Promise<void>;
}

/**
 * Abre la cámara y lee hasta aceptar un código o hasta que se llame a la
 * función devuelta. En cualquiera de los dos casos, y también si se cierra
 * antes de que el navegador entregue la cámara, se detienen todas las pistas.
 *
 * @returns Cómo detener la lectura. Se puede llamar más de una vez.
 */
export function startCameraScan<
  Stream extends { getTracks(): { stop(): void }[] },
>({
  open,
  attach,
  onRead,
  onError,
  wait = () => new Promise((resolve) => setTimeout(resolve, 100)),
}: CameraDeps<Stream>): () => void {
  let stopped = false;
  let stream: Stream | null = null;

  const release = () => {
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = null;
  };
  const stop = () => {
    stopped = true;
    release();
  };

  void (async () => {
    try {
      stream = await open();
      if (stopped) return release();
      const read = await attach(stream);
      const accept = createReadGate();
      while (!stopped) {
        const text = accept(await read());
        if (stopped) return;
        if (text !== null) {
          stop();
          return onRead(text);
        }
        await wait();
      }
    } catch (error) {
      if (stopped) return;
      stop();
      onError(error);
    }
  })();

  return stop;
}
