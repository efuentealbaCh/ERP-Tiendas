import type { ReactNode } from 'react';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  /** Alinea a la derecha montos y cantidades. */
  numeric?: boolean;
  /**
   * Desde qué ancho de la tabla se muestra. Lo que se oculta en el teléfono
   * debe estar en la primera columna o en el detalle de la fila.
   */
  from?: 'md' | 'lg' | 'xl';
  /** El encabezado solo lo oye un lector de pantalla (acciones). */
  hideHeader?: boolean;
  className?: string;
}

const FROM = {
  md: 'hidden @xl:table-cell',
  lg: 'hidden @3xl:table-cell',
  xl: 'hidden @5xl:table-cell',
};

/**
 * Tabla estándar de listados. Si la fila abre algo, su primera columna lleva un
 * control con `ROW_ACTION` y `data-row-action`, que cubre la fila entera.
 */
export function DataTable<Row>({
  caption,
  columns,
  rows,
  rowKey,
  selected,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** La fila con su detalle abierto. */
  selected?: string | null;
}) {
  const classOf = (column: Column<Row>) =>
    cn(
      column.numeric && 'text-right tabular-nums',
      column.from && FROM[column.from],
      column.className,
    );
  return (
    <div className="@container -mx-3 min-w-0">
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.header} className={classOf(column)}>
                <span className={cn(column.hideHeader && 'sr-only')}>
                  {column.header}
                </span>
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const key = rowKey(row);
            return (
              <TableRow
                key={key}
                data-selected={key === selected || undefined}
                className="group/row relative [&:has([data-row-action])]:hover:*:bg-muted data-selected:*:bg-accent [&>td:first-child]:rounded-l-xl [&>td:last-child]:rounded-r-xl"
              >
                {columns.map((column) => (
                  <TableCell key={column.header} className={classOf(column)}>
                    {column.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * Clases del control principal de una fila: su área cubre la fila completa. Los
 * demás controles de la fila van con `relative z-10`.
 */
export const ROW_ACTION =
  'text-left font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';
