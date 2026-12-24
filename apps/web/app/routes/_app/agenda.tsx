import type { AppointmentDto, AppointmentStatus, IsoDate } from '@app/types';
import { can, formatClp, formatPhone } from '@app/utils';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  PanelRight,
  Phone,
  Store,
} from 'lucide-react';
import { useState, type ReactElement } from 'react';
import { EmptyState } from '@/components/shared/empty-state';
import { Facts } from '@/components/shared/facts';
import { ListSkeleton, ResourceView } from '@/components/shared/feedback';
import { Segmented } from '@/components/shared/filters';
import { ItemMenu } from '@/components/shared/item-menu';
import { Modal } from '@/components/shared/modal';
import { PageHeader } from '@/components/shared/page-header';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { useItemActions } from '@/hooks/use-item-actions';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import {
  addDays,
  dayOf,
  formatLongDay,
  formatMonth,
  formatTime,
  formatWeekday,
  mondayOf,
  parseDay,
  todayIn,
} from '@/lib/dates';
import { formatCount } from '@/lib/trade';
import { cn } from '@/lib/utils';

const WEEK = 7;

interface Search {
  dia?: IsoDate;
  vista?: 'semana';
}

export const Route = createFileRoute('/_app/agenda')({
  validateSearch: (search: Record<string, unknown>): Search => ({
    dia: parseDay(search.dia),
    vista: search.vista === 'semana' ? 'semana' : undefined,
  }),
  component: AgendaPage,
});

const STATUS: Record<
  AppointmentStatus,
  { label: string; tone?: 'success' | 'warning' | 'danger'; bar: string }
> = {
  booked: { label: 'Agendada', bar: 'bg-swatch-3-foreground' },
  confirmed: { label: 'Confirmada', tone: 'success', bar: 'bg-primary' },
  checked_in: { label: 'En atención', tone: 'warning', bar: 'bg-warning' },
  completed: { label: 'Atendida', bar: 'bg-input' },
  cancelled: { label: 'Cancelada', tone: 'danger', bar: 'bg-input' },
  no_show: { label: 'No llegó', tone: 'danger', bar: 'bg-input' },
};
/** Ya no ocupan la hora. */
const isOff = ({ status }: AppointmentDto) =>
  status === 'cancelled' || status === 'no_show';

function AgendaPage() {
  const { membership, store } = useBusiness();
  if (!store) {
    return (
      <>
        <PageHeader title="Agenda" />
        <EmptyState
          icon={Store}
          title="No hay un local activo"
          description="Las citas son de un local. El dueño puede activar uno en Ajustes."
        />
      </>
    );
  }
  if (!can(membership.roles, 'agenda.manage')) {
    return (
      <>
        <PageHeader title="Agenda" />
        <EmptyState
          icon={CalendarDays}
          title="Tu agenda todavía no está disponible"
          description="Las citas aún no guardan qué profesional las atiende. Mientras tanto, pregunta tus horas en recepción."
        />
      </>
    );
  }
  return (
    <Agenda
      key={store.id}
      timeZone={store.timezone}
      path={businessPath(
        membership.businessId,
        `/stores/${encodeURIComponent(store.id)}/appointments`,
      )}
    />
  );
}

function Agenda({ path, timeZone }: { path: string; timeZone: string }) {
  const { dia, vista } = Route.useSearch();
  const navigate = Route.useNavigate();
  const [open, setOpen] = useState<AppointmentDto | null>(null);
  const today = todayIn(timeZone);
  const day = dia ?? today;
  const monday = mondayOf(day);
  const days = Array.from({ length: WEEK }, (_, index) =>
    addDays(monday, index),
  );
  // Se pide la semana entera: cambiar de día es inmediato.
  const week = useResource(
    `${path}|${monday}`,
    () =>
      api.request<AppointmentDto[]>(path, {
        query: { from: monday, days: WEEK },
      }),
    { cache: true },
  );
  const byDay = new Map<IsoDate, AppointmentDto[]>();
  for (const appointment of week.data ?? []) {
    const key = dayOf(appointment.startsAt, timeZone);
    byDay.set(key, [...(byDay.get(key) ?? []), appointment]);
  }
  const go = (change: Search) =>
    void navigate({
      search: (current) => ({ ...current, ...change }),
      replace: true,
    });
  const goTo = (target: IsoDate) =>
    go({ dia: target === today ? undefined : target });

  return (
    <>
      <PageHeader
        title="Agenda"
        actions={
          <Segmented
            label="Vista"
            name="vista"
            className="max-lg:hidden"
            value={vista ?? 'dia'}
            onChange={(value) =>
              go({ vista: value === 'semana' ? 'semana' : undefined })
            }
            options={[
              { value: 'dia', label: 'Día' },
              { value: 'semana', label: 'Semana' },
            ]}
          />
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex items-center gap-1">
          <p className="mr-auto font-semibold">{formatMonth(day)}</p>
          {day !== today && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => goTo(today)}
            >
              Hoy
            </Button>
          )}
          <Tooltip label="Semana anterior">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Semana anterior"
              onClick={() => goTo(addDays(day, -WEEK))}
            >
              <ChevronLeft aria-hidden />
            </Button>
          </Tooltip>
          <Tooltip label="Semana siguiente">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Semana siguiente"
              onClick={() => goTo(addDays(day, WEEK))}
            >
              <ChevronRight aria-hidden />
            </Button>
          </Tooltip>
        </div>
        <div
          className={cn(
            'grid grid-cols-7 gap-1',
            vista === 'semana' && 'lg:hidden',
          )}
        >
          {days.map((date) => (
            <DayButton
              key={date}
              day={date}
              today={date === today}
              selected={date === day}
              count={
                week.data &&
                (byDay.get(date) ?? []).filter((item) => !isOff(item)).length
              }
              onSelect={() => goTo(date)}
            />
          ))}
        </div>
      </div>
      <ResourceView
        resource={week}
        loading={<ListSkeleton label="Cargando las citas…" rows={6} />}
      >
        {() => (
          <>
            {vista === 'semana' && (
              <WeekColumns
                days={days}
                today={today}
                byDay={byDay}
                timeZone={timeZone}
                onOpen={setOpen}
                onDay={(date) =>
                  go({
                    dia: date === today ? undefined : date,
                    vista: undefined,
                  })
                }
              />
            )}
            <div className={cn(vista === 'semana' && 'lg:hidden')}>
              <DayList
                day={day}
                appointments={byDay.get(day) ?? []}
                timeZone={timeZone}
                onOpen={setOpen}
              />
            </div>
          </>
        )}
      </ResourceView>
      {open && (
        <AppointmentDetail
          appointment={open}
          timeZone={timeZone}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

function DayButton({
  day,
  today,
  selected,
  count,
  onSelect,
}: {
  day: IsoDate;
  today: boolean;
  selected: boolean;
  /** `null` mientras carga. */
  count: number | null;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${formatLongDay(day)}${today ? ', hoy' : ''}${count === null ? '' : `, ${countLabel(count)}`}`}
      onClick={onSelect}
      className={cn(
        'focus-ring grid min-w-0 cursor-pointer justify-items-center gap-0.5 rounded-xl py-2 hover:bg-muted',
        selected && 'bg-accent text-accent-foreground hover:bg-accent',
      )}
    >
      <span
        className={cn(
          'text-xs',
          selected ? 'text-accent-foreground' : 'text-muted-foreground',
        )}
      >
        {formatWeekday(day)}
      </span>
      <span
        className={cn(
          'grid size-8 place-items-center rounded-full text-lg leading-none font-semibold tabular-nums',
          today && 'bg-primary text-primary-foreground',
        )}
      >
        {Number(day.slice(8))}
      </span>
      <span
        className={cn(
          'min-h-5 text-xs tabular-nums',
          selected ? 'text-accent-foreground' : 'text-muted-foreground',
        )}
      >
        {count !== null && count > 0 && (
          <>
            {count}
            <span className="max-sm:hidden">
              {count === 1 ? ' cita' : ' citas'}
            </span>
          </>
        )}
      </span>
    </button>
  );
}

const countLabel = (count: number) =>
  count === 0
    ? 'sin citas'
    : `${formatCount(count)} ${count === 1 ? 'cita' : 'citas'}`;

/** El clic derecho de una cita, en el día y en la semana. */
function AppointmentMenu({
  appointment,
  onOpen,
  children,
}: {
  appointment: AppointmentDto;
  onOpen: (appointment: AppointmentDto) => void;
  children: ReactElement;
}) {
  const { appointment: actions } = useItemActions();
  return (
    <ItemMenu
      actions={[
        {
          label: 'Ver cita',
          icon: PanelRight,
          onSelect: () => onOpen(appointment),
        },
        ...actions(appointment),
      ]}
    >
      {children}
    </ItemMenu>
  );
}

function DayList({
  day,
  appointments,
  timeZone,
  onOpen,
}: {
  day: IsoDate;
  appointments: AppointmentDto[];
  timeZone: string;
  onOpen: (appointment: AppointmentDto) => void;
}) {
  const kept = appointments.filter((item) => !isOff(item));
  const last = kept.reduce(
    (latest, item) => (item.endsAt > latest ? item.endsAt : latest),
    '',
  );
  return (
    <section aria-labelledby="dia" className="grid gap-3">
      <div className="grid gap-0.5">
        <h2 id="dia" className="text-lg font-semibold">
          {formatLongDay(day)}
        </h2>
        {kept[0] && (
          <p className="text-sm text-muted-foreground tabular-nums">
            {countLabel(kept.length)}, de{' '}
            {formatTime(kept[0].startsAt, timeZone)} a{' '}
            {formatTime(last, timeZone)}
          </p>
        )}
      </div>
      {appointments.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No hay citas este día" />
      ) : (
        <ol className="-mx-3 grid">
          {appointments.map((appointment) => (
            <li key={appointment.id}>
              <AppointmentMenu appointment={appointment} onOpen={onOpen}>
                <button
                  type="button"
                  onClick={() => onOpen(appointment)}
                  className={cn(
                    'focus-ring grid w-full cursor-pointer grid-cols-[3rem_auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-xl px-3 py-2.5 text-left hover:bg-muted data-[state=open]:bg-muted sm:grid-cols-[3.5rem_auto_minmax(0,1fr)_auto] sm:gap-x-4',
                    isOff(appointment) && 'text-muted-foreground',
                  )}
                >
                  <span className="grid tabular-nums">
                    <time
                      dateTime={appointment.startsAt}
                      className="font-semibold"
                    >
                      {formatTime(appointment.startsAt, timeZone)}
                    </time>
                    <span className="text-xs text-muted-foreground">
                      {formatTime(appointment.endsAt, timeZone)}
                    </span>
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      'h-10 w-1 rounded-full',
                      STATUS[appointment.status].bar,
                    )}
                  />
                  <span className="grid min-w-0">
                    <span
                      className={cn(
                        'font-medium wrap-anywhere',
                        isOff(appointment) && 'line-through',
                      )}
                    >
                      {appointment.customer.name}
                    </span>
                    <span className="text-sm wrap-anywhere text-muted-foreground">
                      {appointment.service.name}
                    </span>
                  </span>
                  {appointment.status === 'confirmed' ? (
                    // Lo habitual no lleva insignia: se marca lo que pide atención.
                    <span className="sr-only">Confirmada</span>
                  ) : (
                    <StatusBadge tone={STATUS[appointment.status].tone}>
                      {STATUS[appointment.status].label}
                    </StatusBadge>
                  )}
                </button>
              </AppointmentMenu>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** La semana en columnas; solo donde caben siete. */
function WeekColumns({
  days,
  today,
  byDay,
  timeZone,
  onOpen,
  onDay,
}: {
  days: IsoDate[];
  today: IsoDate;
  byDay: ReadonlyMap<IsoDate, AppointmentDto[]>;
  timeZone: string;
  onOpen: (appointment: AppointmentDto) => void;
  onDay: (day: IsoDate) => void;
}) {
  return (
    <div className="hidden grid-cols-7 gap-1.5 lg:grid">
      {days.map((day) => {
        const appointments = byDay.get(day) ?? [];
        return (
          <section
            key={day}
            aria-label={formatLongDay(day)}
            className="grid min-w-0 content-start gap-1.5"
          >
            <button
              type="button"
              aria-label={`Ver ${formatLongDay(day)}`}
              onClick={() => onDay(day)}
              className="focus-ring flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
            >
              <span
                className={cn(
                  'grid size-7 place-items-center rounded-full font-semibold tabular-nums',
                  today === day && 'bg-primary text-primary-foreground',
                )}
              >
                {Number(day.slice(8))}
              </span>
              <span className="text-sm text-muted-foreground">
                {formatWeekday(day)}
              </span>
            </button>
            {appointments.map((appointment) => (
              <AppointmentMenu
                key={appointment.id}
                appointment={appointment}
                onOpen={onOpen}
              >
                <button
                  type="button"
                  onClick={() => onOpen(appointment)}
                  className={cn(
                    'focus-ring flex cursor-pointer gap-2 rounded-lg bg-muted p-2 text-left text-xs hover:bg-secondary data-[state=open]:bg-secondary',
                    isOff(appointment) && 'text-muted-foreground line-through',
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'w-0.75 shrink-0 rounded-full',
                      STATUS[appointment.status].bar,
                    )}
                  />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-muted-foreground tabular-nums">
                      {formatTime(appointment.startsAt, timeZone)}
                    </span>
                    <span className="line-clamp-2 font-medium wrap-anywhere">
                      {appointment.customer.name}
                    </span>
                    <span className="truncate text-muted-foreground">
                      {appointment.service.name}
                    </span>
                  </span>
                </button>
              </AppointmentMenu>
            ))}
          </section>
        );
      })}
      {days.every((day) => !byDay.get(day)?.length) && (
        <div className="col-span-full">
          <EmptyState icon={CalendarDays} title="No hay citas esta semana" />
        </div>
      )}
    </div>
  );
}

function AppointmentDetail({
  appointment,
  timeZone,
  onClose,
}: {
  appointment: AppointmentDto;
  timeZone: string;
  onClose: () => void;
}) {
  const { membership } = useBusiness();
  const { startsAt, endsAt, status, service, customer } = appointment;
  const minutes = (Date.parse(endsAt) - Date.parse(startsAt)) / 60_000;
  return (
    <Modal
      place="side"
      title={customer.name}
      description={service.name}
      onClose={onClose}
      footer={
        <>
          {can(membership.roles, 'customers.view') && (
            <Button asChild variant="secondary" className="flex-1">
              <Link to="/clientes" search={{ cliente: customer.id }}>
                Ver cliente
              </Link>
            </Button>
          )}
          {customer.phone && (
            <Button asChild className="flex-1">
              <a href={`tel:${customer.phone}`}>
                <Phone aria-hidden />
                Llamar
              </a>
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-1.5">
        <p className="text-4xl font-semibold tracking-tight tabular-nums">
          {formatTime(startsAt, timeZone)}
        </p>
        <p className="text-sm text-muted-foreground">
          {formatLongDay(dayOf(startsAt, timeZone))}
        </p>
      </div>
      <Facts
        rows={[
          [
            'Estado',
            <StatusBadge key="estado" tone={STATUS[status].tone}>
              {STATUS[status].label}
            </StatusBadge>,
          ],
          ['Termina', formatTime(endsAt, timeZone)],
          ['Duración', `${minutes} minutos`],
          [
            'Precio',
            service.price === null ? 'A cotizar' : formatClp(service.price),
          ],
          [
            'Teléfono',
            customer.phone ? formatPhone(customer.phone) : 'Sin teléfono',
          ],
        ]}
      />
    </Modal>
  );
}
