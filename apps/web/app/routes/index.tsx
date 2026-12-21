import { createFileRoute, Link } from '@tanstack/react-router';
import { CalendarDays, Package, Receipt } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/')({ component: HomePage });

const FEATURES = [
  {
    icon: Receipt,
    title: 'Caja',
    text: 'Ventas con pago mixto, arqueo, descuentos autorizados y fiado.',
  },
  {
    icon: Package,
    title: 'Inventario',
    text: 'Stock por local con el historial de cada movimiento.',
  },
  {
    icon: CalendarDays,
    title: 'Agenda',
    text: 'Reservas sin doble agendamiento, señas y trabajos por sesiones.',
  },
];

/** Portada pública, renderizada en el servidor. */
function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center gap-10 p-6">
      <header className="grid gap-4">
        <h1 className="text-4xl font-semibold tracking-tight">ERP-Tiendas</h1>
        <p className="max-w-xl text-lg text-muted-foreground">
          Un solo sistema para los negocios que venden productos y los que
          venden tiempo.
        </p>
        <div>
          <Button asChild size="lg">
            <Link to={import.meta.env.DEV ? '/inicio' : '/ingresar'}>
              Ingresar
            </Link>
          </Button>
        </div>
      </header>
      <ul className="grid gap-4 sm:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="grid gap-2 rounded-lg border bg-card p-4">
            <Icon aria-hidden className="size-5 text-primary" />
            <h2 className="font-semibold">{title}</h2>
            <p className="text-sm text-muted-foreground">{text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
