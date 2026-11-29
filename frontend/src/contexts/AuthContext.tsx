import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  fetchCurrentUser,
  login as apiLogin,
  logout as apiLogout,
  type AuthUser,
} from '@/lib/api'

/** Nombre del rol sembrado por `SeedAdminUser` (backend) — ver CLAUDE.md
 * regla 21. Único lugar del frontend que lo declara; `AppShell`/rutas lo
 * importan de acá en vez de repetir el literal. */
export const ADMIN_ROLE_NAME = 'Administrador'

interface AuthContextValue {
  /** `undefined` mientras se resuelve la sesión al cargar la app (ver
   * `loading`); `null` si no hay sesión válida. */
  user: AuthUser | null
  loading: boolean
  login: (username: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

/**
 * Fuente de verdad de la sesión de empleado (regla 21) — envuelve toda la
 * app. Al montar, intenta `GET /auth/me` contra la cookie httpOnly que
 * pueda existir de una sesión anterior (recargar la página no debería
 * desloguear a nadie mientras el refresh token siga vivo).
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  // Si alguien ya llamó a `login()` (envió el formulario), el chequeo de
  // sesión inicial deja de importar — sin este flag, una llamada lenta a
  // `fetchCurrentUser()` que resuelve DESPUÉS de un login exitoso
  // pisotearía el usuario recién logueado con su propio resultado (`null`,
  // el más común: nadie tenía sesión previa) por pura carrera de timing.
  const loginCalledRef = useRef(false)

  useEffect(() => {
    fetchCurrentUser()
      .then((fetchedUser) => {
        if (!loginCalledRef.current) setUser(fetchedUser)
      })
      .catch((error: unknown) => {
        // Error real (backend caído, red, etc.) — no solo "sin sesión"
        // (eso ya lo maneja `fetchCurrentUser` devolviendo `null`, nunca
        // rechazando). Fail-closed: se trata como no-logueado en vez de
        // dejar una promesa rechazada sin manejar.
        console.error('No se pudo verificar la sesión activa:', error)
        if (!loginCalledRef.current) setUser(null)
      })
      .finally(() => setLoading(false))
  }, [])

  const login = useCallback(async (username: string, password: string) => {
    loginCalledRef.current = true
    const loggedInUser = await apiLogin(username, password)
    setUser(loggedInUser)
  }, [])

  const logout = useCallback(async () => {
    await apiLogout()
    setUser(null)
  }, [])

  // Memoizado: sin esto, cada render de `AuthProvider` (que envuelve toda
  // la app) arma un objeto y closures nuevos, y cada consumidor de
  // `useAuth()` re-renderiza aunque los valores que realmente usa no
  // hayan cambiado.
  const value = useMemo(
    () => ({ user, loading, login, logout }),
    [user, loading, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth() debe usarse dentro de <AuthProvider>')
  return ctx
}
