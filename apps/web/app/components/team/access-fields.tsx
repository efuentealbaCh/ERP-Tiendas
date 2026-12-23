import type { Role, StoreDto } from '@app/types';
import { assignableRoles } from '@app/utils';
import {
  useController,
  useWatch,
  type Control,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { Checkbox, FieldGroup } from '@/components/shared/form-controls';
import { ROLE_HINTS, ROLE_LABELS } from '@/lib/labels';
import type { TeamActor } from '@/lib/team';

export interface AccessValues {
  roles: Role[];
  allStores: boolean;
  storeIds: string[];
}

/**
 * Casillas cuyo valor es siempre una lista, también cuando hay una sola (con
 * `register`, react-hook-form entregaría un texto o `false`).
 */
function CheckboxList({
  control,
  name,
  legend,
  options,
}: {
  control: Control<AccessValues>;
  name: 'roles' | 'storeIds';
  legend: string;
  options: { value: string; label: string; hint?: string }[];
}) {
  const { field, fieldState } = useController({ control, name });
  const selected: string[] = field.value;

  return (
    <FieldGroup legend={legend} error={fieldState.error?.message}>
      <div className="grid">
        {options.map((option, index) => (
          <Checkbox
            key={option.value}
            label={option.label}
            hint={option.hint}
            // El primero recibe el foco cuando el grupo tiene un error.
            ref={index === 0 ? field.ref : undefined}
            checked={selected.includes(option.value)}
            onChange={(event) =>
              field.onChange(
                event.target.checked
                  ? [...selected, option.value]
                  : selected.filter((value) => value !== option.value),
              )
            }
          />
        ))}
      </div>
    </FieldGroup>
  );
}

/** Roles y locales: lo que se elige al invitar y al editar a una persona. */
export function AccessFields({
  control,
  allStoresField,
  actor,
  stores,
}: {
  control: Control<AccessValues>;
  allStoresField: UseFormRegisterReturn;
  actor: TeamActor;
  /** Los que se pueden asignar. */
  stores: StoreDto[];
}) {
  const allStores = useWatch({ control, name: 'allStores' });
  // Quien está limitado a unos locales no puede dar acceso a todos.
  const limited = actor.storeIds.length > 0;

  return (
    <>
      <CheckboxList
        control={control}
        name="roles"
        legend="Roles"
        options={assignableRoles(actor.roles).map((role) => ({
          value: role,
          label: ROLE_LABELS[role],
          hint: ROLE_HINTS[role],
        }))}
      />
      {!limited && (
        <Checkbox
          label="Todos los locales, también los nuevos"
          {...allStoresField}
        />
      )}
      {!allStores && (
        <CheckboxList
          control={control}
          name="storeIds"
          legend="Locales"
          options={stores.map((store) => ({
            value: store.id,
            label: store.active ? store.name : `${store.name} (desactivado)`,
          }))}
        />
      )}
    </>
  );
}
