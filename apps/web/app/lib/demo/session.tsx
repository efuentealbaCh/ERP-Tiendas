import { MODULE_KEYS, type ModuleKey, type Role } from '@app/types';
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/*
 * Sesión simulada: permite ver la interfaz con cada rol y módulo.
 * En la fase 1 la reemplaza `AuthProvider` con los datos de `/api/auth/me`.
 */
interface DemoSession {
  role: Role;
  modules: ModuleKey[];
  setRole: (role: Role) => void;
  toggleModule: (module: ModuleKey) => void;
}

const DemoSessionContext = createContext<DemoSession | null>(null);

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<Role>('owner');
  const [modules, setModules] = useState<ModuleKey[]>([...MODULE_KEYS]);

  const value = useMemo<DemoSession>(
    () => ({
      role,
      modules,
      setRole,
      toggleModule: (module) =>
        setModules((current) =>
          current.includes(module)
            ? current.filter((key) => key !== module)
            : [...current, module],
        ),
    }),
    [role, modules],
  );

  return <DemoSessionContext value={value}>{children}</DemoSessionContext>;
}

export function useDemoSession(): DemoSession {
  const session = useContext(DemoSessionContext);
  if (!session) throw new Error('Falta DemoSessionProvider');
  return session;
}
