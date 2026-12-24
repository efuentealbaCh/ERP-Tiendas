import type { AuditEntryDto, IsoDate } from '@app/types';
import {
  ChevronRight,
  ListFilter,
  PanelRight,
  Rows3,
  UserRound,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  DataTable,
  ROW_ACTION,
  type Column,
} from '@/components/shared/data-table';
import { useItemActions } from '@/hooks/use-item-actions';
import {
  ACTION_LABELS,
  describeEntry,
  groupEntries,
  summarize,
  type AuditContext,
} from '@/lib/audit';
import { dayOf, formatShortDay, formatTime } from '@/lib/dates';
import { BUSINESS_TIMEZONE } from '@/lib/format';
import type { ItemActions } from '@/lib/item-actions';
import { cn } from '@/lib/utils';
import { AuditDetail } from './audit-detail';

interface Row {
  id: string;
  /** La primera fila de su día lo destaca. */
  newDay: boolean;
  day: IsoDate;
  entry: AuditEntryDto;
  /** Presente en la fila que resume varios cambios iguales. */
  group?: {
    entries: readonly AuditEntryDto[];
    open: boolean;
    partial: boolean;
  };
  /** Un cambio desplegado bajo su grupo. */
  nested?: boolean;
}

/** Quién hizo el cambio, como lo ve el negocio. */
export const actorName = ({ actor }: AuditEntryDto) =>
  actor.kind === 'platform' ? 'Plataforma' : actor.name;

/** El registro, un cambio por línea. El detalle completo se abre al costado. */
export function AuditTable({
  entries,
  more,
  context,
  today,
  showStore,
}: {
  entries: readonly AuditEntryDto[];
  /** Hay más páginas: el último grupo puede seguir en la próxima. */
  more: boolean;
  context: AuditContext;
  today: IsoDate;
  showStore: boolean;
}) {
  const [detail, setDetail] = useState<AuditEntryDto | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const actionsFor = useEntryActions();

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const runs = groupEntries(entries);
  let lastDay = '';
  const rows = runs.flatMap((run, index): Row[] => {
    const [entry] = run;
    if (!entry) return [];
    const day = dayOf(entry.at, BUSINESS_TIMEZONE);
    const newDay = day !== lastDay;
    lastDay = day;
    if (run.length === 1) return [{ id: entry.id, day, newDay, entry }];
    const id = `grupo-${entry.id}`;
    const open = expanded.has(id);
    const partial = more && index === runs.length - 1;
    return [
      { id, day, newDay, entry, group: { entries: run, open, partial } },
      ...(open ? run : []).map((each) => ({
        id: each.id,
        day,
        newDay: false,
        entry: each,
        nested: true,
      })),
    ];
  });

  const textOf = ({ entry, group }: Row) => {
    if (!group) {
      const { subject, changes } = describeEntry(entry, context);
      return { subject, summary: summarize(changes) || entry.reason };
    }
    const names = group.entries.flatMap(
      (each) => describeEntry(each, context).subject ?? [],
    );
    return {
      subject: `${group.entries.length} cambios${group.partial ? ' o más' : ''}`,
      summary: [...new Set(names)].join(', '),
    };
  };
  const storeOf = ({ entry }: Row) =>
    entry.storeId && (context.storeNames.get(entry.storeId) ?? 'Otro local');

  const columns: Column<Row>[] = [
    {
      header: 'Cuándo',
      className:
        'whitespace-nowrap tabular-nums [td&]:align-top @3xl:[td&]:align-middle',
      cell: ({ day, newDay, entry }) => (
        <time
          dateTime={entry.at}
          className="grid text-muted-foreground @3xl:grid-cols-[3.5rem_auto]"
        >
          <span className={cn(newDay && 'font-semibold text-foreground')}>
            {day === today ? 'Hoy' : formatShortDay(day)}
            {day.slice(0, 4) !== today.slice(0, 4) && ` ${day.slice(0, 4)}`}
          </span>
          <span>{formatTime(entry.at, BUSINESS_TIMEZONE)}</span>
        </time>
      ),
    },
    {
      header: 'Acción',
      className:
        'w-full max-w-0 @3xl:w-auto @3xl:max-w-none @3xl:whitespace-nowrap',
      cell: (row) => {
        const { entry, group, nested } = row;
        const { subject, summary } = textOf(row);
        return (
          <div className={cn('grid gap-0.5', nested && 'pl-6')}>
            <button
              type="button"
              data-row-action
              aria-expanded={group?.open}
              aria-haspopup={group ? undefined : 'dialog'}
              className={cn(
                ROW_ACTION,
                'flex cursor-pointer gap-1.5',
                nested && 'font-normal text-muted-foreground',
              )}
              onClick={() => (group ? toggle(row.id) : setDetail(entry))}
            >
              {group && (
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150',
                    group.open && 'rotate-90',
                  )}
                />
              )}
              {ACTION_LABELS[entry.action] ?? entry.action}
            </button>
            <Folded>{subject}</Folded>
            <Folded muted>
              {[summary, actorName(entry)].filter(Boolean).join(' · ')}
            </Folded>
          </div>
        );
      },
    },
    {
      header: 'Qué',
      from: 'lg',
      className: 'max-w-52 truncate',
      cell: (row) => textOf(row).subject,
    },
    {
      header: 'Cambio',
      from: 'lg',
      className: 'w-full max-w-0 truncate text-muted-foreground tabular-nums',
      cell: (row) => textOf(row).summary,
    },
    {
      header: 'Quién',
      from: 'lg',
      className: 'max-w-44 truncate',
      cell: ({ entry }) => actorName(entry),
    },
    ...(showStore
      ? [
          {
            header: 'Local',
            from: 'xl' as const,
            className: 'max-w-36 truncate text-muted-foreground',
            cell: storeOf,
          },
        ]
      : []),
  ];

  return (
    <>
      <DataTable
        caption="Cambios registrados, del más reciente al más antiguo"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        selected={detail?.id}
        menu={{
          from: 'lg',
          label: ({ entry }) =>
            `Acciones de ${ACTION_LABELS[entry.action]}, ${formatTime(entry.at, BUSINESS_TIMEZONE)}`,
          actions: ({ id, entry, group }) =>
            group
              ? [
                  {
                    label: group.open ? 'Contraer' : 'Ver uno por uno',
                    icon: Rows3,
                    onSelect: () => toggle(id),
                  },
                  ...actionsFor.filters(entry),
                ]
              : [
                  {
                    label: 'Ver detalle',
                    icon: PanelRight,
                    onSelect: () => setDetail(entry),
                  },
                  ...actionsFor.subject(entry),
                  ...actionsFor.filters(entry),
                ],
        }}
      />
      {detail && (
        <AuditDetail
          entry={detail}
          context={context}
          onClose={() => setDetail(null)}
        />
      )}
    </>
  );
}

/** Lo que en una tabla angosta va bajo la acción y no en su columna. */
function Folded({
  muted = false,
  children,
}: {
  muted?: boolean;
  children: ReactNode;
}) {
  if (!children) return null;
  return (
    <span
      className={cn(
        'truncate @3xl:hidden',
        muted && 'text-xs text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

/** Ir a lo que cambió, o ver solo lo parecido a esta entrada. */
function useEntryActions() {
  const { catalogItem, history } = useItemActions();
  return {
    subject: ({ entity, entityId }: AuditEntryDto): ItemActions => {
      if (!entityId) return [];
      return entity === 'catalog_item' || entity === 'store_price'
        ? catalogItem({ id: entityId })
        : [history(entityId)];
    },
    filters: ({ actor, action }: AuditEntryDto): ItemActions => [
      actor.userId !== null && {
        label: 'Solo lo de esta persona',
        icon: UserRound,
        link: { to: '/auditoria', search: { persona: actor.userId } },
      },
      {
        label: 'Solo esta acción',
        icon: ListFilter,
        link: { to: '/auditoria', search: { accion: action } },
      },
    ],
  };
}
