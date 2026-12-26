import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditEntryDto,
  type IsoDate,
  type MemberDto,
} from '@app/types';
import { can } from '@app/utils';
import { X } from 'lucide-react';
import { useState } from 'react';
import {
  ClearFilters,
  FilterMenu,
  Segmented,
  Toolbar,
  type FilterOption,
} from '@/components/shared/filters';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useResource } from '@/hooks/use-resource';
import { api } from '@/lib/api';
import { ACTION_LABELS, areaOf, AREAS } from '@/lib/audit';
import { useBusiness } from '@/lib/business';
import { businessPath } from '@/lib/business-path';
import { addDays, parseDay } from '@/lib/dates';

/** Los filtros, como van en la dirección. */
export interface AuditSearch {
  /** El área: `catalogo`, `equipo` o `negocio`. */
  tipo?: string;
  local?: string;
  persona?: string;
  /** El historial de un solo ítem, local, persona… */
  elemento?: string;
  accion?: AuditAction;
  desde?: IsoDate;
  hasta?: IsoDate;
}

const PERIODS: { value: string; label: string; days?: number }[] = [
  { value: '', label: 'Cualquier fecha' },
  { value: 'hoy', label: 'Hoy', days: 1 },
  { value: '7', label: 'Últimos 7 días', days: 7 },
  { value: '30', label: 'Últimos 30 días', days: 30 },
  { value: 'otro', label: 'Elegir fechas' },
];

/** Las personas del equipo, y la elegida aunque ya no esté en él. */
function usePeople(
  chosen: string | undefined,
  entries: readonly AuditEntryDto[] | null,
): FilterOption[] {
  const { businessId, roles } = useBusiness().membership;
  const seesTeam = can(roles, 'members.manage');
  const members = useResource(
    seesTeam ? `members|${businessId}` : 'members|sin acceso',
    () =>
      seesTeam
        ? api.request<MemberDto[]>(businessPath(businessId, '/members'))
        : Promise.resolve([]),
    { cache: true },
  );
  const people = (members.data ?? []).map(({ userId, name }) => ({
    value: userId,
    label: name,
  }));
  // Quien ya no está en la lista sigue teniendo nombre en sus entradas.
  if (chosen && !people.some(({ value }) => value === chosen)) {
    const known = entries?.find(({ actor }) => actor.userId === chosen);
    people.push({
      value: chosen,
      label: known?.actor.name ?? 'Otra persona',
    });
  }
  return people;
}

/** Qué parte del registro se mira. */
export function AuditFilters({
  search,
  entries,
  today,
  onChange,
  onClear,
}: {
  search: AuditSearch;
  /** Lo que se ve: da nombre al elemento o a la persona elegidos. */
  entries: readonly AuditEntryDto[] | null;
  today: IsoDate;
  onChange: (patch: AuditSearch) => void;
  onClear: () => void;
}) {
  const { stores } = useBusiness();
  const people = usePeople(search.persona, entries);
  const area = AREAS.find(({ slug }) => slug === search.tipo)?.area;
  const filtered = Object.values(search).some((value) => value !== undefined);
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
    onChange({
      desde: days === undefined ? undefined : addDays(today, 1 - days),
      hasta: undefined,
    });
  };

  const chooseArea = (slug: string) => {
    const next = AREAS.find((each) => each.slug === slug);
    const keepsAction =
      !next || (search.accion && areaOf(search.accion) === next.area);
    onChange({
      tipo: next?.slug,
      accion: keepsAction ? search.accion : undefined,
    });
  };

  return (
    <Toolbar>
      <Segmented
        label="Área"
        name="area"
        value={search.tipo ?? ''}
        onChange={chooseArea}
        className="max-sm:w-full"
        options={[
          { value: '', label: 'Todo' },
          ...AREAS.map(({ slug, label }) => ({ value: slug, label })),
        ]}
      />
      {search.elemento && (
        <Button
          type="button"
          variant="outline"
          className="max-w-full border-transparent bg-accent text-accent-foreground hover:bg-accent/70"
          aria-label="Dejar de ver solo este historial"
          onClick={() => onChange({ elemento: undefined })}
        >
          <span className="truncate">
            {entries?.[0]?.subject
              ? `Historial de ${entries[0].subject}`
              : 'Un solo historial'}
          </span>
          <X aria-hidden />
        </Button>
      )}
      <FilterMenu
        label="Acción"
        value={search.accion ?? ''}
        onChange={(value) =>
          onChange({ accion: AUDIT_ACTIONS.find((each) => each === value) })
        }
        options={[
          { value: '', label: 'Todas las acciones' },
          ...AUDIT_ACTIONS.filter(
            (action) => !area || areaOf(action) === area,
          ).map((action) => ({
            value: action,
            label: ACTION_LABELS[action],
          })),
        ]}
      />
      {people.length > 0 && (
        <FilterMenu
          label="Persona"
          value={search.persona ?? ''}
          onChange={(value) => onChange({ persona: value || undefined })}
          options={[{ value: '', label: 'Todas las personas' }, ...people]}
        />
      )}
      {stores.length > 1 && (
        <FilterMenu
          label="Local"
          value={search.local ?? ''}
          onChange={(value) => onChange({ local: value || undefined })}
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
            onChange={(day) => onChange({ desde: parseDay(day) })}
          />
          a
          <DayInput
            label="Hasta"
            value={search.hasta}
            min={search.desde}
            max={today}
            onChange={(day) => onChange({ hasta: parseDay(day) })}
          />
        </div>
      )}
      <ClearFilters
        visible={filtered || custom}
        onClear={() => {
          setCustom(false);
          onClear();
        }}
      />
    </Toolbar>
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
