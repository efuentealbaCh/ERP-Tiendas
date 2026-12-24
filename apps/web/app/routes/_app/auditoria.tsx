import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditEntryDto,
  type CategoryDto,
  type IsoDate,
  type Page,
} from '@app/types';
import { createFileRoute } from '@tanstack/react-router';
import { ScrollText, SearchX } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { ListSkeleton, PagedView } from '@/components/shared/feedback';
import { ClearFilters, FilterMenu, Toolbar } from '@/components/shared/filters';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { Input } from '@/components/ui/input';
import { usePaged } from '@/hooks/use-paged';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import {
  ACTION_LABELS,
  describeActing,
  describeChanges,
  ENTITY_LABELS,
  type AuditContext,
  type ChangeLine,
} from '@/lib/audit';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import {
  addDays,
  dayOf,
  formatLongDay,
  formatTime,
  parseDay,
  todayIn,
} from '@/lib/dates';
import { BUSINESS_TIMEZONE } from '@/lib/format';

interface Search {
  local?: string;
  accion?: AuditAction;
  desde?: IsoDate;
  hasta?: IsoDate;
}

export const Route = createFileRoute('/_app/auditoria')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    local:
      typeof search.local === 'string' && search.local !== ''
        ? search.local
        : undefined,
    accion: AUDIT_ACTIONS.find((action) => action === search.accion),
    desde: parseDay(search.desde),
    hasta: parseDay(search.hasta),
  }),
  component: AuditGate,
});

/** Con un cajero activo la auditoría no se lee: exige la cuenta (D5). */
function AuditGate() {
  const { acting } = useBusiness();
  if (!acting) return <AuditPage />;
  return (
    <>
      <PageHeader title="Auditoría" description="Quién hizo qué y cuándo." />
      <Notice tone="warning" static>
        <strong>Hay un cajero activo.</strong> La auditoría se ve solo con tu
        cuenta. Cierra sesión e ingresa con tu correo y clave.
      </Notice>
    </>
  );
}

const PERIODS: { value: string; label: string; days?: number }[] = [
  { value: '', label: 'Cualquier fecha' },
  { value: 'hoy', label: 'Hoy', days: 1 },
  { value: '7', label: 'Últimos 7 días', days: 7 },
  { value: '30', label: 'Últimos 30 días', days: 30 },
  { value: 'otro', label: 'Elegir fechas' },
];

function AuditPage() {
  const { membership, stores } = useBusiness();
  const { businessId, roles } = membership;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const path = businessPath(businessId, '/audit');
  const query = {
    storeId: search.local,
    action: search.accion,
    from: search.desde,
    to: search.hasta,
  };
  const entries = usePaged(path, JSON.stringify(query), (cursor) =>
    api.request<Page<AuditEntryDto>>(path, { query: { ...query, cursor } }),
  );
  // Solo ponen nombre a las categorías del detalle: si no llegan, se lee igual.
  const categories = useResource(
    `categories|${businessId}`,
    () =>
      api.request<CategoryDto[]>(
        businessPath(businessId, '/catalog/categories'),
      ),
    { cache: true },
  );
  const context: AuditContext = {
    storeNames: new Map(stores.map((store) => [store.id, store.name])),
    categoryNames: new Map(
      (categories.data ?? []).map((category) => [category.id, category.name]),
    ),
  };
  const filtered = Object.values(search).some((value) => value !== undefined);
  const today = todayIn(BUSINESS_TIMEZONE);
  /** Eligió poner las fechas a mano, aunque todavía no escriba ninguna. */
  const [custom, setCustom] = useState(false);
  const preset = PERIODS.find(
    ({ days }) =>
      days !== undefined &&
      search.hasta === undefined &&
      search.desde === addDays(today, 1 - days),
  );
  const period = custom
    ? 'otro'
    : (preset?.value ?? (search.desde || search.hasta ? 'otro' : ''));

  const choosePeriod = (value: string) => {
    setCustom(value === 'otro');
    const days = PERIODS.find((each) => each.value === value)?.days;
    void navigate({
      search: (current) => ({
        ...current,
        desde: days === undefined ? undefined : addDays(today, 1 - days),
        hasta: undefined,
      }),
      replace: true,
    });
  };

  const setFilter = (name: keyof Search, value: string) =>
    void navigate({
      search: (current) => ({ ...current, [name]: value || undefined }),
      replace: true,
    });

  return (
    <>
      <PageHeader
        title="Auditoría"
        description={
          roles.includes('owner')
            ? 'Quién hizo cada cambio y quién lo autorizó. No se puede editar ni borrar.'
            : 'Los cambios de tus locales. Los del negocio completo los ve solo el dueño.'
        }
      />
      <Toolbar>
        <FilterMenu
          label="Acción"
          value={search.accion ?? ''}
          onChange={(value) => setFilter('accion', value)}
          options={[
            { value: '', label: 'Todas las acciones' },
            ...AUDIT_ACTIONS.map((action) => ({
              value: action,
              label: ACTION_LABELS[action],
            })),
          ]}
        />
        {stores.length > 1 && (
          <FilterMenu
            label="Local"
            value={search.local ?? ''}
            onChange={(value) => setFilter('local', value)}
            options={[
              { value: '', label: 'Todos los locales' },
              ...stores.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        )}
        <FilterMenu
          label="Fecha"
          value={period}
          onChange={choosePeriod}
          options={PERIODS}
        />
        {period === 'otro' && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground max-sm:w-full">
            <DayInput
              label="Desde"
              value={search.desde}
              max={search.hasta ?? today}
              onChange={(day) => setFilter('desde', day)}
            />
            a
            <DayInput
              label="Hasta"
              value={search.hasta}
              min={search.desde}
              max={today}
              onChange={(day) => setFilter('hasta', day)}
            />
          </div>
        )}
        <ClearFilters
          visible={filtered || custom}
          onClear={() => {
            setCustom(false);
            void navigate({ search: {}, replace: true });
          }}
        />
      </Toolbar>

      <PagedView
        list={entries}
        loading={<ListSkeleton label="Cargando el registro…" />}
      >
        {(items) =>
          items.length > 0 ? (
            <Timeline entries={items} context={context} today={today} />
          ) : filtered ? (
            <EmptyState
              icon={SearchX}
              title="Ninguna entrada coincide con los filtros"
              description="Prueba con más días o con otra acción."
            />
          ) : (
            <EmptyState
              icon={ScrollText}
              title="Todavía no hay cambios registrados"
            />
          )
        }
      </PagedView>
    </>
  );
}

/** Un extremo del período. Solo avisa de un día completo dentro del rango. */
function DayInput({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value?: IsoDate;
  min?: IsoDate;
  max: IsoDate;
  onChange: (day: string) => void;
}) {
  return (
    <Input
      // Al limpiar los filtros desde fuera, el campo parte de cero.
      key={value ?? ''}
      type="date"
      aria-label={label}
      className="min-w-0 sm:w-38"
      defaultValue={value}
      min={min}
      max={max}
      onBlur={(event) => {
        const { value: next, validity } = event.target;
        if (validity.valid && next !== (value ?? '')) onChange(next);
      }}
      onChange={(event) => {
        // Elegido en el calendario: con el teclado se espera a salir del campo.
        const { value: next, validity } = event.target;
        if (next !== '' && validity.valid && next !== value) onChange(next);
      }}
    />
  );
}

/** Las entradas seguidas de un mismo día, en el orden en que llegan. */
function byDay(entries: readonly AuditEntryDto[]) {
  const days: { day: IsoDate; entries: AuditEntryDto[] }[] = [];
  for (const entry of entries) {
    const day = dayOf(entry.at, BUSINESS_TIMEZONE);
    const last = days.at(-1);
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
}

function Timeline({
  entries,
  context,
  today,
}: {
  entries: readonly AuditEntryDto[];
  context: AuditContext;
  today: IsoDate;
}) {
  return (
    <div className="@container grid gap-8">
      {byDay(entries).map(({ day, entries: ofDay }) => (
        <section key={day} aria-labelledby={`dia-${day}`}>
          <h2 id={`dia-${day}`} className="pb-2 font-semibold">
            {day === today ? 'Hoy' : formatLongDay(day)}
            {day.slice(0, 4) !== today.slice(0, 4) && ` de ${day.slice(0, 4)}`}
          </h2>
          <ol className="-mx-3 grid">
            {ofDay.map((entry) => (
              <Entry key={entry.id} entry={entry} context={context} />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function Entry({
  entry,
  context,
}: {
  entry: AuditEntryDto;
  context: AuditContext;
}) {
  const changes = describeChanges(entry, context);
  // El módulo, o el nombre que no cambió, dice sobre qué fue la acción.
  const about = changes.find(
    ({ field, before, after }) =>
      field === 'module' ||
      (field === 'name' && (before === null || before === after)),
  );
  const subject = about?.after;
  const details = changes.filter(
    (change) => change.field !== 'storeId' && change !== about,
  );
  const acting = describeActing(entry.actingStoreId, context);
  const who = entry.actor.kind === 'platform' ? 'Plataforma' : entry.actor.name;
  return (
    <li className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 text-sm hover:bg-muted @3xl:grid-cols-[3rem_16rem_minmax(0,1fr)]">
      <time dateTime={entry.at} className="text-muted-foreground tabular-nums">
        {formatTime(entry.at, BUSINESS_TIMEZONE)}
      </time>
      <div className="grid content-start gap-0.5 wrap-anywhere">
        <span className="font-medium">
          {ACTION_LABELS[entry.action] ?? entry.action}
        </span>
        <span className="text-xs text-muted-foreground">
          {who}
          {acting && `, ${acting}`}
        </span>
        {entry.authorizedBy && (
          <span className="text-xs text-muted-foreground">
            Autorizó {entry.authorizedBy.name}
          </span>
        )}
      </div>
      <dl className="col-start-2 grid content-start gap-0.5 @3xl:col-start-3">
        {subject && (
          <div>
            <dt className="sr-only">{about?.label}</dt>
            <dd className="font-medium wrap-anywhere">{subject}</dd>
          </div>
        )}
        {entry.storeId && (
          <Detail label="Local">
            {context.storeNames.get(entry.storeId) ?? 'Otro local'}
          </Detail>
        )}
        {details.map((change) => (
          <Detail key={change.field} label={change.label}>
            <Change change={change} />
          </Detail>
        ))}
        {entry.reason && <Detail label="Motivo">{entry.reason}</Detail>}
        {!entry.storeId &&
          !subject &&
          details.length === 0 &&
          !entry.reason && (
            <Detail label="Sobre">
              {ENTITY_LABELS[entry.entity] ?? entry.entity}
            </Detail>
          )}
      </dl>
    </li>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 wrap-anywhere tabular-nums">{children}</dd>
    </div>
  );
}

function Change({ change: { before, after } }: { change: ChangeLine }) {
  return (
    <>
      {before !== null && before !== '—' && before !== after && (
        <>
          <span className="sr-only">Antes: </span>
          <del className="text-muted-foreground">{before}</del>
          <span className="sr-only">. Ahora:</span>{' '}
        </>
      )}
      {after === null || after === '—' ? 'Sin valor' : after}
    </>
  );
}
