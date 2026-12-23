import { formatClp } from '@app/utils';
import { createFileRoute, Link } from '@tanstack/react-router';
import { BrandMark } from '@/components/layout/brand';
import { PriceTag } from '@/components/shared/price-tag';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/')({ component: HomePage });

/** Lo que se vende y lo que se agenda, en la misma góndola. */
const SHELVES = [
  [
    { name: 'Marraqueta', price: 2290, detail: 'el kilo' },
    { name: 'Manicure permanente', price: 18_000, detail: '60 minutos' },
  ],
  [
    { name: 'Corte y barba', price: 14_000, detail: '45 minutos' },
    { name: 'Leche entera 1 litro', price: 1190, detail: 'la unidad' },
  ],
  [
    { name: 'Detergente 3 litros', price: 7990, detail: 'la unidad' },
    { name: 'Evaluación dental', price: 25_000, detail: '30 minutos' },
  ],
];

const MODULES = [
  {
    title: 'Caja',
    text: 'Vende con lector o con el teclado, combina medios de pago y cuadra el efectivo al cierre.',
  },
  {
    title: 'Inventario',
    text: 'El stock de cada local, con aviso antes de que un producto se acabe.',
  },
  {
    title: 'Agenda',
    text: 'Las horas de cada profesional, sin dos clientes en el mismo horario.',
  },
];

/** Portada pública, renderizada en el servidor. */
function HomePage() {
  const entry = import.meta.env.DEV ? '/inicio' : '/ingresar';
  return (
    <div className="min-h-dvh">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 py-5 lg:gap-20 lg:px-8">
        <header className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-2.5 font-semibold">
            <BrandMark className="size-8" />
            ERP-Tiendas
          </span>
          <Button asChild variant="ghost">
            <Link to={entry}>Ingresar</Link>
          </Button>
        </header>
        <main className="grid gap-16 pb-16 lg:gap-24">
          <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_28rem]">
            <div className="grid justify-items-start gap-5">
              <h1 className="max-w-xl text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:text-6xl">
                Lo que vendes y lo que agendas, en una sola caja
              </h1>
              <p className="max-w-md text-lg text-pretty text-muted-foreground">
                Para almacenes, panaderías, peluquerías y consultas: cada
                negocio activa solo lo que usa.
              </p>
              <Button asChild size="lg" className="mt-2">
                <Link to={entry}>Ingresar a mi negocio</Link>
              </Button>
            </div>
            <Shelves />
          </div>
          <ul className="grid gap-x-12 gap-y-8 sm:grid-cols-3">
            {MODULES.map(({ title, text }) => (
              <li key={title} className="grid content-start gap-1.5">
                <h2 className="text-lg font-semibold">{title}</h2>
                <p className="text-pretty text-muted-foreground">{text}</p>
              </li>
            ))}
          </ul>
        </main>
      </div>
    </div>
  );
}

function Shelves() {
  return (
    <div aria-hidden className="grid gap-7">
      {SHELVES.map((shelf) => (
        <div
          key={shelf[0]!.name}
          className="relative grid grid-cols-2 gap-3 px-3 pt-3.5 sm:gap-4 sm:px-5"
        >
          <div className="absolute inset-x-0 top-0 h-11 rounded-md bg-primary" />
          {shelf.map(({ name, price, detail }) => (
            <PriceTag
              key={name}
              name={name}
              price={formatClp(price)}
              detail={detail}
              className="relative content-between shadow-popover"
            />
          ))}
        </div>
      ))}
    </div>
  );
}
