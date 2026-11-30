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
}

/** Tabla estándar de listados, con estado vacío y desplazamiento en móvil. */
export function DataTable<Row extends { id: string }>({
  caption,
  columns,
  rows,
  emptyMessage = 'No hay registros todavía.',
}: {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  emptyMessage?: string;
}) {
  return (
    // `min-w-0`: dentro de una grilla, la tabla se desplaza y no la ensancha.
    <div className="min-w-0 rounded-lg border bg-card">
      <Table>
        <TableCaption className="sr-only">{caption}</TableCaption>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead
                key={column.header}
                className={cn(column.numeric && 'text-right')}
              >
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="py-8 text-center text-muted-foreground"
              >
                {emptyMessage}
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => (
            <TableRow key={row.id}>
              {columns.map((column) => (
                <TableCell
                  key={column.header}
                  className={cn(column.numeric && 'text-right tabular-nums')}
                >
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
