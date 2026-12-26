import { ArrowDown, ArrowUp } from 'lucide-react';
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
import type { ItemActions } from '@/lib/item-actions';
import { cn } from '@/lib/utils';
import { ItemMenu } from './item-menu';
import { RowMenu } from './row-menu';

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
  /** Con esto la columna se puede ordenar: es su nombre en `sort.by`. */
  sort?: string;
  /** Lo que muestra en la fila del total. */
  total?: ReactNode;
  /** El encabezado solo lo oye un lector de pantalla (acciones). */
  hideHeader?: boolean;
  className?: string;
}

/** El orden vigente. Ordenar las filas es de quien usa la tabla. */
export interface Sort {
  by: string;
  ascending: boolean;
  onSort: (by: string) => void;
}

/** Las acciones de cada fila: en su «⋯» y con clic derecho sobre ella. */
export interface TableMenu<Row> {
  actions: (row: Row) => ItemActions;
  /** El nombre accesible del «⋯»: `Acciones de Lácteos`. */
  label: (row: Row) => string;
  /** Desde qué ancho hay «⋯»; en menos, la fila ya abre su detalle. */
  from?: Column<Row>['from'];
}

const FROM = {
  md: 'hidden @xl:table-cell',
  lg: 'hidden @3xl:table-cell',
  xl: 'hidden @5xl:table-cell',
};

/** Recorta la fila y no sus celdas: la última puede estar oculta. */
const ROUNDED = '[clip-path:inset(0_round_var(--radius-xl))]';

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
  sort,
  menu,
}: {
  caption: string;
  columns: Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** La fila con su detalle abierto. */
  selected?: string | null;
  sort?: Sort;
  menu?: TableMenu<Row>;
}) {
  const shown: Column<Row>[] = menu
    ? [
        ...columns,
        {
          header: 'Acciones',
          hideHeader: true,
          from: menu.from,
          className: 'w-12 py-1 text-right',
          cell: (row) => (
            <RowMenu label={menu.label(row)} actions={menu.actions(row)} />
          ),
        },
      ]
    : columns;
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
            {shown.map((column) => (
              <TableHead
                key={column.header}
                className={classOf(column)}
                aria-sort={
                  sort && column.sort === sort.by
                    ? sort.ascending
                      ? 'ascending'
                      : 'descending'
                    : undefined
                }
              >
                {sort && column.sort ? (
                  <SortButton column={column} name={column.sort} sort={sort} />
                ) : (
                  <span className={cn(column.hideHeader && 'sr-only')}>
                    {column.header}
                  </span>
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.some((column) => column.total !== undefined) && (
            <TableRow className={cn(ROUNDED, '*:bg-muted *:font-semibold')}>
              {shown.map((column) => (
                <TableCell key={column.header} className={classOf(column)}>
                  {column.total}
                </TableCell>
              ))}
            </TableRow>
          )}
          {rows.map((row) => {
            const key = rowKey(row);
            const line = (
              <TableRow
                key={key}
                data-selected={key === selected || undefined}
                className={cn(
                  ROUNDED,
                  'group/row relative [&:has([data-row-action])]:hover:*:bg-muted data-[state=open]:*:bg-muted data-selected:*:bg-accent',
                )}
              >
                {shown.map((column) => (
                  <TableCell key={column.header} className={classOf(column)}>
                    {column.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            );
            return menu ? (
              <ItemMenu key={key} actions={menu.actions(row)}>
                {line}
              </ItemMenu>
            ) : (
              line
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** El encabezado de una columna que ordena. La flecha marca solo la vigente. */
function SortButton<Row>({
  column,
  name,
  sort,
}: {
  column: Column<Row>;
  name: string;
  sort: Sort;
}) {
  const active = name === sort.by;
  const Arrow = sort.ascending ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => sort.onSort(name)}
      className={cn(
        'focus-ring -mx-1 inline-flex h-9 cursor-pointer items-center gap-1 rounded-md px-1 hover:text-foreground',
        // La flecha crece hacia afuera: el texto sigue alineado con su columna.
        column.numeric && 'flex-row-reverse',
        active && 'text-foreground',
      )}
    >
      {column.header}
      {active && <Arrow aria-hidden className="size-3.5" />}
    </button>
  );
}

/**
 * Clases del control principal de una fila: su área cubre la fila completa. Los
 * demás controles de la fila van con `relative z-10`.
 */
export const ROW_ACTION =
  'text-left font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';
