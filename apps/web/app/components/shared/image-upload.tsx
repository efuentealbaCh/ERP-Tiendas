import { PHOTO_CONTENT_TYPES } from '@app/types';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal } from '@/components/shared/modal';
import { Notice } from '@/components/shared/notice';
import { Button } from '@/components/ui/button';
import { useAction } from '@/hooks/use-action';
import { api } from '@/lib/api';
import { imageProblem } from '@/lib/catalog';

/** Subir 8 MB por una conexión de teléfono tarda más que una solicitud normal. */
const UPLOAD_TIMEOUT_MS = 60_000;

/** Un archivo elegido y la dirección `blob:` con la que se previsualiza. */
function usePreview() {
  const [preview, setPreview] = useState<{ file: File; url: string } | null>(
    null,
  );
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview.url);
  }, [preview]);
  return {
    preview,
    choose: (file: File | null) =>
      setPreview(file ? { file, url: URL.createObjectURL(file) } : null),
  };
}

/**
 * La imagen de algo que admite una sola (la foto de un ítem, el logo del
 * negocio): muestra la actual, deja elegir otra con vista previa antes de
 * subirla y quitarla con confirmación. Sin permiso (`editable`) solo se ve.
 */
export function ImageUpload<Saved>({
  path,
  noun,
  image,
  editable,
  hasImage,
  disabled,
  onChanged,
}: {
  /** Ruta de la api que acepta `PUT` con los bytes y `DELETE`. */
  path: string;
  noun: 'foto' | 'logo';
  /** Cómo se ve: la imagen elegida aún sin subir o, con `null`, la actual. */
  image: (previewUrl: string | null) => ReactNode;
  editable: boolean;
  hasImage: boolean;
  disabled: boolean;
  onChanged: (saved: Saved) => void | Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { preview, choose } = usePreview();
  const { pending, error, run, clear } = useAction();
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const failure = problem ?? error;

  return (
    <div className="grid justify-items-start gap-4">
      {image(preview?.url ?? null)}
      {editable && (
        <>
          <input
            ref={input}
            type="file"
            accept={PHOTO_CONTENT_TYPES.join(',')}
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              // Permite volver a elegir el mismo archivo después de cancelar.
              event.target.value = '';
              if (!file) return;
              clear();
              const found = imageProblem(file);
              setProblem(found);
              if (!found) choose(file);
            }}
          />
          {preview ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={disabled || pending}
                onClick={() =>
                  void run(async () => {
                    const saved = await api.request<Saved>(path, {
                      method: 'PUT',
                      body: preview.file,
                      timeoutMs: UPLOAD_TIMEOUT_MS,
                    });
                    await onChanged(saved);
                    choose(null);
                  })
                }
              >
                {pending ? 'Subiendo…' : `Guardar ${noun}`}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  clear();
                  choose(null);
                }}
              >
                Cancelar
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => input.current?.click()}
              >
                {hasImage ? `Cambiar ${noun}` : `Subir ${noun}`}
              </Button>
              {hasImage && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  onClick={() => {
                    clear();
                    setProblem(null);
                    setRemoving(true);
                  }}
                >
                  Quitar {noun}
                </Button>
              )}
            </div>
          )}
          {failure && (
            <Notice tone="error" className="justify-self-stretch">
              {failure}
            </Notice>
          )}
          {!hasImage && !preview && !failure && (
            <p className="text-xs text-muted-foreground">
              JPEG, PNG o WebP, hasta 8 MB.
            </p>
          )}
        </>
      )}
      {removing && (
        <RemoveImage
          path={path}
          noun={noun}
          onRemoved={onChanged}
          onClose={() => setRemoving(false)}
        />
      )}
    </div>
  );
}

/** Confirma antes de quitar la imagen, que se borra sin vuelta atrás. */
function RemoveImage<Saved>({
  path,
  noun,
  onRemoved,
  onClose,
}: {
  path: string;
  noun: 'foto' | 'logo';
  onRemoved: (saved: Saved) => void | Promise<void>;
  onClose: () => void;
}) {
  const { pending, error, run } = useAction();
  return (
    <Modal
      title={`Quitar ${noun === 'foto' ? 'la foto' : 'el logo'}`}
      description="Se borra y no se puede recuperar. Puedes subir otra imagen cuando quieras."
      onClose={onClose}
    >
      {error && <Notice tone="error">{error}</Notice>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              await onRemoved(
                await api.request<Saved>(path, { method: 'DELETE' }),
              );
              onClose();
            })
          }
        >
          {pending ? 'Quitando…' : `Quitar ${noun}`}
        </Button>
      </div>
    </Modal>
  );
}
