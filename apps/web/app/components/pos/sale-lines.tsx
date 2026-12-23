import type { SaleDto } from '@app/types';

/** Lo que se vendió: el primero nombra la venta y el resto la acompaña. */
export function SaleLines({ sale: { lines } }: { sale: SaleDto }) {
  const [first, ...rest] = lines;
  if (!first) return 'Sin productos';
  return (
    <>
      {first.name}
      {rest.length > 0 && (
        <span className="font-normal text-muted-foreground">
          {`, ${rest.map((line) => line.name).join(', ')}`}
        </span>
      )}
    </>
  );
}
