import { X } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const PLACES = {
  center:
    'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md rounded-2xl starting:scale-[0.97]',
  /** Detalle de una fila: al costado; en el teléfono sube desde abajo. */
  side: 'mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none rounded-t-2xl starting:translate-y-8 sm:my-2 sm:mr-2 sm:ml-auto sm:h-[calc(100dvh-1rem)] sm:max-h-none sm:w-[27rem] sm:rounded-2xl sm:starting:translate-x-8 sm:starting:translate-y-0',
};

/**
 * Ventana sobre la pantalla con el `<dialog>` del navegador: atrapa el foco, se
 * cierra con Escape y lo devuelve al botón que la abrió. No inserta estilos en
 * línea, que la CSP bloquearía. El foco empieza en el campo marcado con
 * `data-autofocus`: `autoFocus` de React no sirve, porque enfoca antes de que
 * se abra la ventana.
 */
export function Modal({
  title,
  description,
  place = 'center',
  media,
  onClose,
  footer,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** `side` es para leer un detalle: también se cierra tocando afuera. */
  place?: keyof typeof PLACES;
  /** Foto o iniciales junto al título. */
  media?: ReactNode;
  onClose: () => void;
  /** Acciones siempre a la vista, bajo el contenido que se desplaza. */
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // De diseño, para cerrar antes de que React quite el elemento: así el
  // navegador devuelve el foco.
  useLayoutEffect(() => {
    const dialog = ref.current;
    // Desde un menú, el foco vuelve a su botón: la opción elegida desaparece.
    const menu = document.activeElement?.closest('[role=menu]');
    const opener = menu?.getAttribute('aria-labelledby');
    if (opener) document.getElementById(opener)?.focus();
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => dialog?.close();
  }, []);

  return (
    // El teclado ya lo cierra con Escape: el clic afuera es un atajo del puntero.
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (place === 'side' && event.target === event.currentTarget) onClose();
      }}
      className={cn(
        'overflow-hidden bg-card text-card-foreground shadow-popover transition duration-200 ease-out backdrop:bg-foreground/40 backdrop:transition-opacity backdrop:duration-200 open:flex starting:opacity-0 starting:backdrop:opacity-0',
        PLACES[place],
        className,
      )}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex items-start gap-3 px-5 pt-5 pb-4">
          {media}
          <div className="grid min-w-0 flex-1 gap-1">
            <h2
              id={titleId}
              className="text-lg leading-6 font-semibold wrap-anywhere"
            >
              {title}
            </h2>
            {description && (
              <div
                id={descriptionId}
                className="text-sm text-pretty text-muted-foreground"
              >
                {description}
              </div>
            )}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Cerrar"
            className="-mt-1.5 -mr-2 text-muted-foreground"
            onClick={onClose}
          >
            <X aria-hidden />
          </Button>
        </header>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto px-5 pt-1 pb-5">
          {children}
        </div>
        {footer && (
          <footer className="flex flex-wrap justify-end gap-2 px-5 pt-1 pb-5">
            {footer}
          </footer>
        )}
      </div>
    </dialog>
  );
}
