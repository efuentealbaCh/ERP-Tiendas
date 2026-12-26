import { CircleAlert, CircleCheck, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { dismissToast, onToasts, readToasts, type Toast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const TONES = {
  success: { icon: CircleCheck, className: 'text-success' },
  warning: { icon: TriangleAlert, className: 'text-warning' },
  error: { icon: CircleAlert, className: 'text-destructive' },
};

const VISIBLE_MS = { success: 5000, warning: 9000, error: 9000 };

/** Los avisos de `toast()`. Se monta una vez, en el marco de la aplicación. */
export function Toaster() {
  const toasts = useSyncExternalStore(onToasts, readToasts, readToasts);
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-20 z-50 grid justify-items-center gap-2 sm:right-5 sm:bottom-5 sm:left-auto sm:justify-items-end max-lg:sm:bottom-20"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} toast={item} />
      ))}
    </div>
  );
}

function ToastCard({ toast }: { toast: Toast }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(
      () => dismissToast(toast.id),
      VISIBLE_MS[toast.tone],
    );
    return () => clearTimeout(timer);
  }, [paused, toast]);

  const { icon: Icon, className } = TONES[toast.tone];
  return (
    <div
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      className="pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl bg-popover py-3 pr-2 pl-3.5 text-sm shadow-popover transition duration-200 ease-out starting:translate-y-2 starting:opacity-0"
    >
      <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', className)} />
      <p className="min-w-0 flex-1 wrap-anywhere">{toast.text}</p>
      <button
        type="button"
        aria-label="Cerrar el aviso"
        className="focus-ring -my-1 grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
        onClick={() => dismissToast(toast.id)}
      >
        <X aria-hidden className="size-4" />
      </button>
    </div>
  );
}
