import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** Pie de un formulario en una ventana: cancelar y enviar. */
export function FormActions({
  cancelLabel = 'Cancelar',
  onClose,
  children,
}: {
  cancelLabel?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap justify-end gap-2 pt-1">
      <Button type="button" variant="ghost" onClick={onClose}>
        {cancelLabel}
      </Button>
      {children}
    </div>
  );
}
