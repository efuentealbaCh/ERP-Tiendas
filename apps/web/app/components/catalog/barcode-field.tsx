import { Link } from '@tanstack/react-router';
import { Camera, X } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { BarcodeScanner } from '@/components/barcode-scanner';
import { FieldError } from '@/components/shared/form-controls';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cameraAvailable } from '@/lib/camera-scan';
import { readCodeEntry, type BarcodeProblem } from '@/lib/catalog';

/**
 * Los códigos de barras de un producto. Digitar, el lector (que teclea y cierra
 * con Enter) y la cámara terminan en la misma lista. `draft` es lo escrito que
 * aún no se agrega: lo guarda el formulario, para incluirlo al enviar.
 */
export function BarcodeField({
  codes,
  onChange,
  draft,
  onDraftChange,
  error,
  onError,
  problems,
}: {
  codes: readonly string[];
  onChange: (codes: string[]) => void;
  draft: string;
  onDraftChange: (draft: string) => void;
  /** Por qué no entró lo escrito. */
  error: string | null;
  onError: (error: string | null) => void;
  /** Los que la api rechazó, por su posición. */
  problems: readonly BarcodeProblem[];
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [scanning, setScanning] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const errorId = `${id}-error`;

  const add = (raw: string) => {
    const entry = readCodeEntry(raw, codes);
    if (!entry.ok) {
      onDraftChange(raw.trim());
      onError(entry.message);
      return;
    }
    onChange([...codes, entry.code]);
    onDraftChange('');
    onError(null);
    setAnnouncement(`Código ${entry.code} agregado.`);
  };

  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>Códigos de barras (opcional)</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            ref={input}
            id={id}
            value={draft}
            inputMode="numeric"
            autoComplete="off"
            placeholder="Escribe o escanea un código"
            className="min-w-48 flex-1"
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              onDraftChange(event.target.value);
              onError(null);
            }}
            onKeyDown={(event) => {
              // El lector termina la ráfaga con Enter: agrega, no envía.
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
                return;
              }
              event.preventDefault();
              if (draft.trim() !== '') add(draft);
            }}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              add(draft);
              input.current?.focus();
            }}
          >
            Agregar
          </Button>
          {cameraAvailable() && (
            <Button
              type="button"
              variant="outline"
              onClick={() => setScanning(true)}
            >
              <Camera aria-hidden />
              Escanear con la cámara
            </Button>
          )}
        </div>
        <FieldError id={errorId} error={error ?? undefined} />
      </div>
      {codes.length > 0 && (
        <ul aria-label="Códigos del producto" className="grid gap-1">
          {codes.map((code, index) => {
            const problem = problems.find((entry) => entry.index === index);
            return (
              <li key={code} className="grid gap-1">
                <span className="flex items-center gap-1 justify-self-start rounded-md bg-muted py-0.5 pr-0.5 pl-3">
                  <span className="font-mono text-sm tabular-nums">{code}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Quitar el código ${code}`}
                    onClick={() => {
                      onChange(codes.filter((other) => other !== code));
                      input.current?.focus();
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                </span>
                {problem && (
                  <p role="alert" className="text-sm text-destructive">
                    {problem.message}{' '}
                    {problem.itemId && (
                      // En otra pestaña: esta conserva lo que se está escribiendo.
                      <Link
                        to="/catalogo/$itemId"
                        params={{ itemId: problem.itemId }}
                        target="_blank"
                        className="font-medium underline underline-offset-4"
                      >
                        Ver ese producto
                      </Link>
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {scanning && (
        <BarcodeScanner
          onClose={() => setScanning(false)}
          onRead={(text) => {
            setScanning(false);
            add(text);
          }}
        />
      )}
    </div>
  );
}
