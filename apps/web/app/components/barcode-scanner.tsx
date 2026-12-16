import { Flashlight, FlashlightOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { startCameraScan } from '@/lib/camera-scan';

/** Solo con HTTPS (o `localhost`) y un navegador que sepa abrir la cámara. */
export function cameraAvailable(): boolean {
  return (
    window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

/**
 * El lector se baja recién al abrir la cámara, y su `.wasm` sale del propio
 * origen: por defecto la librería lo pediría a jsDelivr.
 */
async function loadDetector() {
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] =
    await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
  prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? wasmUrl : prefix + path,
    },
  });
  return new BarcodeDetector({
    formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'],
  });
}

/** `torch` y `focusMode` no están en los tipos del DOM: no todos los navegadores los tienen. */
interface ExtraCapabilities {
  torch?: boolean;
  focusMode?: string[];
}

type Status = 'starting' | 'reading' | 'denied' | 'failed';

const PROBLEMS: Record<'denied' | 'failed', string> = {
  denied:
    'No tenemos permiso para usar la cámara. Puedes darlo en los ajustes del navegador o escribir el código.',
  failed:
    'No pudimos abrir la cámara o el lector. Cierra esta ventana y escribe el código.',
};

/**
 * Ventana que lee un código de barras con la cámara. Entrega el texto leído y
 * no hace nada más con él: quien la abre decide qué es. Se cierra sola al
 * ocultarse la página.
 */
export function BarcodeScanner({
  onRead,
  onClose,
}: {
  onRead: (text: string) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [status, setStatus] = useState<Status>('starting');
  /** `null`: la cámara no tiene linterna. */
  const [torch, setTorch] = useState<boolean | null>(null);
  const callbacks = useRef({ onRead, onClose });
  useEffect(() => {
    callbacks.current = { onRead, onClose };
  });

  useEffect(() => {
    const node = video.current;
    if (!node) return;
    const stop = startCameraScan({
      open: () =>
        navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
          },
        }),
      attach: async (stream) => {
        const detector = await loadDetector();
        node.srcObject = stream;
        await node.play();
        const [camera] = stream.getVideoTracks();
        track.current = camera ?? null;
        const capabilities = (camera?.getCapabilities?.() ??
          {}) as ExtraCapabilities;
        if (capabilities.focusMode?.includes('continuous')) {
          // Si el navegador lo rechaza, se sigue leyendo con su enfoque.
          void camera
            ?.applyConstraints({
              advanced: [
                { focusMode: 'continuous' } as MediaTrackConstraintSet,
              ],
            })
            .catch(() => undefined);
        }
        setTorch(capabilities.torch ? false : null);
        setStatus('reading');
        // El lector recibe el `<video>` entero: analiza todo el cuadro.
        return async () =>
          (await detector.detect(node)).map((found) => found.rawValue);
      },
      onRead: (text) => {
        navigator.vibrate?.(80);
        callbacks.current.onRead(text);
      },
      onError: (error) =>
        setStatus(
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? 'denied'
            : 'failed',
        ),
    });
    const closeWhenHidden = () => {
      if (document.hidden) callbacks.current.onClose();
    };
    document.addEventListener('visibilitychange', closeWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', closeWhenHidden);
      stop();
      track.current = null;
      node.srcObject = null;
    };
  }, []);

  const toggleTorch = () => {
    const next = !torch;
    void track.current
      ?.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      })
      .then(() => setTorch(next))
      .catch(() => setTorch(null));
  };
  const problem = status === 'denied' || status === 'failed' ? status : null;

  return (
    <Modal
      title="Escanear con la cámara"
      description={
        problem ? undefined : 'Pon el código de barras dentro de la franja.'
      }
      onClose={onClose}
      className="w-full max-w-full rounded-none border-x-0 sm:max-w-xl sm:rounded-xl sm:border-x"
    >
      {problem && <Notice tone="error">{PROBLEMS[problem]}</Notice>}
      <div
        hidden={problem !== null}
        className="relative -mx-5 overflow-hidden bg-black sm:mx-0 sm:rounded-lg"
      >
        <video
          ref={video}
          muted
          playsInline
          aria-label="Vista de la cámara"
          className="max-h-[60dvh] min-h-48 w-full object-contain"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-[5%] top-1/2 h-2/5 -translate-y-1/2 rounded-lg border-2 border-white/80"
        />
        {status === 'starting' && (
          <p
            role="status"
            className="absolute inset-0 grid place-items-center text-sm text-white"
          >
            Abriendo la cámara…
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {torch !== null && !problem && (
          <Button type="button" variant="outline" onClick={toggleTorch}>
            {torch ? <FlashlightOff aria-hidden /> : <Flashlight aria-hidden />}
            {torch ? 'Apagar linterna' : 'Encender linterna'}
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          {problem ? 'Escribir el código' : 'Cancelar'}
        </Button>
      </div>
    </Modal>
  );
}
