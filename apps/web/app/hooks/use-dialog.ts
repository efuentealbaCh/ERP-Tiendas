import { useEffectEvent, useLayoutEffect, useRef } from 'react';

/**
 * Abre un `<dialog>` mientras está montado. Escape avisa con `onClose` en vez de
 * cerrarlo por su cuenta, y con `dismiss` también un clic en el velo.
 */
export function useDialog(onClose: () => void, { dismiss = false } = {}) {
  const ref = useRef<HTMLDialogElement>(null);
  const close = useEffectEvent(onClose);
  const canDismiss = useEffectEvent(() => dismiss);

  // De diseño, para cerrar antes de que React quite el elemento: así el
  // navegador devuelve el foco.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const onCancel = (event: Event) => {
      // También llega el `cancel` de un campo de archivo de adentro.
      if (event.target !== dialog) return;
      event.preventDefault();
      close();
    };
    const onClick = (event: MouseEvent) => {
      if (event.target === dialog && canDismiss()) close();
    };
    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('click', onClick);
    // Desde un menú, el foco vuelve a su botón: la opción elegida desaparece.
    const menu = document.activeElement?.closest('[role=menu]');
    const opener = menu?.getAttribute('aria-labelledby');
    if (opener) document.getElementById(opener)?.focus();
    dialog.showModal();
    // Sin un campo por donde empezar, el foco queda en la ventana: en su primer
    // botón, Firefox y Safari mostrarían el anillo aunque se abra con el puntero.
    (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog).focus();
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('click', onClick);
      dialog.close();
    };
  }, []);

  return ref;
}
