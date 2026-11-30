/**
 * El negocio y el local con los que se está trabajando. Los roles salen de la
 * membresía de `/auth/me`; con un cajero activo son los del cajero y solo hay un
 * negocio y un local.
 */
import {
  MODULE_KEYS,
  type BusinessDto,
  type MembershipSummary,
  type ModuleKey,
  type StoreDto,
} from '@app/types';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useResource, type Resource } from '@/hooks/use-resource';
import { api } from './api';
import {
  browserStorage,
  pickById,
  readSelection,
  storeKey,
  writeSelection,
} from './selection';

export const businessPath = (businessId: string, suffix = '') =>
  `/businesses/${encodeURIComponent(businessId)}${suffix}`;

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
  reload,
  selectBusiness,
  children,
}: {
  data: BusinessData;
  membership: MembershipSummary;
  memberships: MembershipSummary[];
  reload: () => Promise<void>;
  selectBusiness: (businessId: string) => void;
  children: ReactNode;
}) {
  const key = storeKey(membership.businessId);
  const [chosenStore, setChosenStore] = useState(() =>
    readSelection(browserStorage(), key),
  );
  const active = data.stores.filter((store) => store.active);

  const value: CurrentBusiness = {
    ...data,
    membership,
    memberships,
    store: pickById(active, (store) => store.id, chosenStore),
    enabledModules: MODULE_KEYS.filter((name) => data.business.modules[name]),
    readOnly: data.business.status === 'suspended',
    reload,
    selectBusiness,
    selectStore: (storeId) => {
      writeSelection(browserStorage(), key, storeId);
      setChosenStore(storeId);
    },
  };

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
