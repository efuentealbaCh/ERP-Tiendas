/**
 * El negocio y el local con los que se está trabajando. Los roles salen de la
 * membresía de `/auth/me`; con un cajero activo son los del cajero y solo hay un
 * negocio y un local.
 */
import {
  MODULE_KEYS,
  type ActingMember,
  type BusinessDto,
  type MembershipSummary,
  type ModuleKey,
  type StoreDto,
} from '@app/types';
import { changeNeedsAccount, type Action } from '@app/utils';
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useResource, type Resource } from '@/hooks/use-resource';
import { api } from './api';
import { businessPath } from './business-path';
import {
  browserStorage,
  pickById,
  readSelection,
  storeKey,
  writeSelection,
} from './selection';

export interface BusinessData {
  business: BusinessDto;
  /** Los que la persona alcanza; el dueño ve también los desactivados. */
  stores: StoreDto[];
}

export function useBusinessData(
  membership: MembershipSummary,
): Resource<BusinessData> {
  const { businessId, roles, storeIds } = membership;
  // Si cambian los roles o los locales, la api responde otra cosa.
  const key = `${businessId}|${roles.join()}|${storeIds.join()}`;
  return useResource(key, async () => {
    const [business, stores] = await Promise.all([
      api.request<BusinessDto>(businessPath(businessId)),
      api.request<StoreDto[]>(businessPath(businessId, '/stores')),
    ]);
    return { business, stores };
  });
}

export interface CurrentBusiness extends BusinessData {
  membership: MembershipSummary;
  memberships: MembershipSummary[];
  /** El local elegido entre los activos; `null` si no hay ninguno. */
  store: StoreDto | null;
  enabledModules: ModuleKey[];
  /** Negocio suspendido: solo se puede consultar. */
  readOnly: boolean;
  /** Hay un cajero activo en el equipo. */
  acting: boolean;
  /** El cajero activo: los locales de su membresía y el del dispositivo. */
  cashier: ActingMember | null;
  /** Vuelve a pedir el negocio y sus locales sin ocultar la pantalla. */
  reload: () => Promise<void>;
  selectBusiness: (businessId: string) => void;
  selectStore: (storeId: string) => void;
}

const BusinessContext = createContext<CurrentBusiness | null>(null);

export function BusinessProvider({
  data,
  membership,
  memberships,
  cashier,
  reload,
  selectBusiness,
  children,
}: {
  data: BusinessData;
  membership: MembershipSummary;
  memberships: MembershipSummary[];
  cashier: ActingMember | null;
  reload: () => Promise<void>;
  selectBusiness: (businessId: string) => void;
  children: ReactNode;
}) {
  const key = storeKey(membership.businessId);
  const [chosenStore, setChosenStore] = useState(() =>
    readSelection(browserStorage(), key),
  );
  const value = useMemo<CurrentBusiness>(
    () => ({
      ...data,
      membership,
      memberships,
      store: pickById(
        data.stores.filter((store) => store.active),
        (store) => store.id,
        chosenStore,
      ),
      enabledModules: MODULE_KEYS.filter((name) => data.business.modules[name]),
      readOnly: data.business.status === 'suspended',
      acting: cashier !== null,
      cashier,
      reload,
      selectBusiness,
      selectStore: (storeId) => {
        writeSelection(browserStorage(), key, storeId);
        setChosenStore(storeId);
      },
    }),
    [
      data,
      membership,
      memberships,
      chosenStore,
      cashier,
      reload,
      selectBusiness,
      key,
    ],
  );

  return <BusinessContext value={value}>{children}</BusinessContext>;
}

/** `null` en una cuenta sin negocio (por ejemplo, el operador). */
export function useOptionalBusiness(): CurrentBusiness | null {
  return useContext(BusinessContext);
}

export function useBusiness(): CurrentBusiness {
  const business = useContext(BusinessContext);
  if (!business) throw new Error('Falta BusinessProvider');
  return business;
}

/**
 * Si los cambios de una acción están cerrados en la pantalla. La api es la que
 * autoriza.
 *
 * @returns `accountRequired` si lo cierra un cajero activo (D5), para
 * explicarlo; `locked` además con el negocio suspendido.
 */
export function useChangeLock(action: Action) {
  const { acting, readOnly } = useBusiness();
  const accountRequired = acting && changeNeedsAccount(action);
  return { accountRequired, locked: readOnly || accountRequired };
}
