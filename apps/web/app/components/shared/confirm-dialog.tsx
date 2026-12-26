import { useAction } from '@/hooks/use-action';
import { Button } from '@/components/ui/button';
import { Modal } from './modal';
import { Notice } from './notice';

/**
 * Pide confirmar un cambio que afecta a otros. Si `onConfirm` falla, explica por
 * qué y deja la ventana abierta; cerrarla es de quien la abrió.
 */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  destructive = false,
  onClose,
  onConfirm,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const { pending, error, run } = useAction();
  return (
    <Modal
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant={destructive ? 'destructive' : 'default'}
            disabled={pending}
            onClick={() => void run(onConfirm)}
          >
            {pending ? 'Guardando…' : confirmLabel}
          </Button>
        </>
      }
    >
      {error && <Notice tone="error">{error}</Notice>}
    </Modal>
  );
}
