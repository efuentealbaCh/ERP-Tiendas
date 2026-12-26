import type { ReactNode } from 'react';
import { BrandMark } from './brand';

/** Marco de las pantallas sin sesión. */
export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main className="grid min-h-dvh content-center justify-items-center bg-card px-5 py-10 sm:bg-background">
      <div className="grid w-full max-w-md gap-7 bg-card sm:rounded-2xl sm:p-10 sm:shadow-panel">
        <div className="grid gap-5">
          <BrandMark className="size-10" />
          <div className="grid gap-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {description && (
              <p className="text-sm text-pretty wrap-anywhere text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">{children}</div>
      </div>
    </main>
  );
}
