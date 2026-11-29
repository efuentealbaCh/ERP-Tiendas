/**
 * Cliente HTTP mínimo hacia el backend. `VITE_API_URL` apunta al puerto
 * PUBLICADO del backend en el host (ver frontend/.env.example) — el
 * navegador nunca está dentro de la red interna de Docker.
 */
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3000'

// La key de AdminKeyGuard no es un JWT de sesión — es una credencial de
// operador compartida (regla de negocio 7). Se guarda en sessionStorage,
// no localStorage: se pierde al cerrar la pestaña, coherente con lo
// sensible que es una key que no está ligada a un usuario.
const ADMIN_KEY_STORAGE_KEY = 'erp_admin_key'

export function getAdminKey(): string | null {
  return sessionStorage.getItem(ADMIN_KEY_STORAGE_KEY)
}
export function setAdminKey(key: string): void {
  sessionStorage.setItem(ADMIN_KEY_STORAGE_KEY, key)
}
export function clearAdminKey(): void {
  sessionStorage.removeItem(ADMIN_KEY_STORAGE_KEY)
  // Le avisa a quien esté mostrando contenido protegido (ver AdminKeyGate)
  // que la key dejó de ser válida, sin acoplar este módulo a React.
  window.dispatchEvent(new Event('admin-key-cleared'))
}

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Token CSRF de doble-submit (ver AuthGuard/CsrfGuard/auth.constants.ts en
// el backend, regla 21): viaja en una cookie NO httpOnly a propósito,
// justamente para poder leerla acá y ecoarla en el header en cada
// mutación. Nombres centralizados acá (un solo lugar en todo el
// frontend) — mismo criterio que `auth.constants.ts` del lado del backend.
const CSRF_COOKIE = 'csrf_token'
const CSRF_HEADER = 'X-CSRF-Token'

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
  return match ? decodeURIComponent(match[1]) : null
}

const SAFE_METHODS = new Set(['GET', 'HEAD'])

interface RequestOptions extends RequestInit {
  /** Adjunta `x-admin-key` desde sessionStorage — rutas bajo AdminKeyGuard. */
  admin?: boolean
  /**
   * Rutas de empleado protegidas por `AuthGuard` (cookie httpOnly de
   * sesión, regla 21): manda `credentials: 'include'` + header CSRF en
   * mutaciones, y si el access token ya expiró (401), intenta un refresh
   * silencioso una vez antes de fallar — el usuario no debería notar un
   * access token vencido mientras el refresh siga siendo válido.
   */
  auth?: boolean
}

async function request<T>(
  path: string,
  options: RequestOptions = {},
  isRetry = false,
): Promise<T> {
  const { admin, auth, ...init } = options
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')

  if (admin) {
    const key = getAdminKey()
    if (key) headers.set('x-admin-key', key)
  }

  const method = (init.method ?? 'GET').toUpperCase()
  if (auth && !SAFE_METHODS.has(method)) {
    const csrf = getCookie(CSRF_COOKIE)
    if (csrf) headers.set(CSRF_HEADER, csrf)
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers,
    // Siempre 'include': el backend y el frontend viven en orígenes
    // distintos (puertos), así que sin esto el navegador ni manda ni
    // guarda ninguna cookie (ni la de admin-panel-menos-relevante ni la
    // de sesión de empleado).
    credentials: 'include',
  })

  if (!res.ok) {
    // 401 en una ruta admin: la key guardada ya no sirve (o nunca se
    // puso), se limpia para que la pantalla vuelva a pedirla.
    if (res.status === 401 && admin) clearAdminKey()

    // Access token vencido en una ruta de empleado: un solo intento de
    // refresh silencioso + reintento del request original. Si el refresh
    // también falla (refresh token vencido/revocado), se deja fallar en
    // serio — quien llama decide qué hacer (ver AuthContext: desloguea).
    if (res.status === 401 && auth && !isRetry && path !== '/auth/refresh') {
      const refreshed = await tryRefresh()
      if (refreshed) return request<T>(path, options, true)
    }

    let message = `Error ${res.status}`
    try {
      const body = (await res.json()) as { message?: string | string[] }
      if (body.message) {
        message = Array.isArray(body.message) ? body.message.join(', ') : body.message
      }
    } catch {
      // el body no era JSON válido — se usa el mensaje genérico de arriba
    }
    throw new ApiError(res.status, message)
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// Refresh en curso, compartido entre requests concurrentes — sin esto, dos
// llamadas autenticadas que expiran al mismo tiempo (ej. `Promise.all([
// getUsers(), getRoles()])` en UsersManagement) dispararían cada una su
// propio POST /auth/refresh. El backend rota el refresh token en cada uso
// (regla 21): la segunda de las dos presentaría un token que la primera ya
// dejó revocado, y la detección de reuso del backend interpretaría eso
// como robo — revocando TODAS las sesiones del usuario por una carrera
// del lado del cliente, no un ataque real.
let refreshPromise: Promise<boolean> | null = null

function tryRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise

  refreshPromise = (async () => {
    try {
      const csrf = getCookie(CSRF_COOKIE)
      const headers = new Headers()
      if (csrf) headers.set(CSRF_HEADER, csrf)
      const res = await fetch(`${API_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers,
      })
      return res.ok
    } catch {
      return false
    }
  })().finally(() => {
    refreshPromise = null
  })

  return refreshPromise
}

export interface BusinessProfile {
  id: string
  businessName: string
  legalName: string | null
  taxId: string | null
  logoPath: string | null
  primaryColor: string | null
  secondaryColor: string | null
  address: string | null
  phone: string | null
  email: string | null
  updatedAt: string
}

/** Espejo de UpdateBusinessProfileDto del backend — todo opcional a
 * propósito, un mismo tipo cubre la primera configuración y ediciones
 * parciales (ver business-config.service.ts). */
export interface UpdateBusinessProfileInput {
  businessName?: string
  legalName?: string
  taxId?: string
  primaryColor?: string
  secondaryColor?: string
  address?: string
  phone?: string
  email?: string
}

export function getBusinessProfile(): Promise<BusinessProfile | null> {
  return request('/admin/business-profile', { method: 'GET', admin: true })
}

export function updateBusinessProfile(data: UpdateBusinessProfileInput): Promise<BusinessProfile> {
  return request('/admin/business-profile', {
    method: 'PATCH',
    body: JSON.stringify(data),
    admin: true,
  })
}

// ---------------------------------------------------------------------
// Auth (login/refresh/logout/me) — sesión de empleado, regla 21.
// ---------------------------------------------------------------------

/** Identidad normalizada del usuario logueado — unifica las dos formas
 * distintas en que el backend la devuelve: `/auth/login` (`{id, role:
 * {id,name}}`, sanitizado para no filtrar el JWT) y `/auth/me` (los claims
 * crudos del access token, `{sub, role}` como string, sin round-trip a
 * BD). El resto del frontend solo conoce esta forma. */
export interface AuthUser {
  id: string
  username: string
  role: string
}

interface LoginResponse {
  id: string
  username: string
  role: { id: string; name: string }
}

interface MeResponse {
  sub: string
  username: string
  role: string
}

export async function login(username: string, password: string): Promise<AuthUser> {
  const res = await request<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
  return { id: res.id, username: res.username, role: res.role.name }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  try {
    const res = await request<MeResponse>('/auth/me', { method: 'GET', auth: true })
    return { id: res.sub, username: res.username, role: res.role }
  } catch (error) {
    // Sin sesión (nunca logueado, o refresh también venció) — estado
    // normal al cargar la app, no un error para mostrarle a nadie.
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export async function logout(): Promise<void> {
  // La cookie `csrf_token` puede no existir más si el access/refresh ya
  // vencieron — el propio backend tolera un logout sin CSRF válido
  // devolviendo 403 en vez de crashear; acá simplemente no importa el
  // resultado, el objetivo es limpiar el estado del lado del cliente.
  await request('/auth/logout', { method: 'POST', auth: true }).catch(() => undefined)
}

// ---------------------------------------------------------------------
// Roles (gestión admin-only — regla 21, RequireRole('Administrador'))
// ---------------------------------------------------------------------

export interface Role {
  id: string
  name: string
  description: string | null
}

export function getRoles(): Promise<Role[]> {
  return request('/roles', { method: 'GET', auth: true })
}

// ---------------------------------------------------------------------
// Usuarios (gestión admin-only — regla 21, RequireRole('Administrador'))
// ---------------------------------------------------------------------

export interface User {
  id: string
  username: string
  roleId: string
  role: Role
  createdAt: string
  active: boolean
}

export interface CreateUserInput {
  username: string
  password: string
  roleId: string
}

/** Todo opcional — un mismo tipo cubre "cambiar rol", "cambiar password" y
 * "activar/desactivar" por separado (mismo patrón que UpdateUserDto). */
export interface UpdateUserInput {
  username?: string
  password?: string
  roleId?: string
  active?: boolean
}

export function getUsers(): Promise<User[]> {
  return request('/users', { method: 'GET', auth: true })
}

export function createUser(data: CreateUserInput): Promise<User> {
  return request('/users', { method: 'POST', body: JSON.stringify(data), auth: true })
}

export function updateUser(id: string, data: UpdateUserInput): Promise<User> {
  return request(`/users/${id}`, { method: 'PATCH', body: JSON.stringify(data), auth: true })
}

/** Soft-delete (regla 21 / UsersService.remove) — no borra la fila, solo
 * `active = false`. Reactivar es un `updateUser(id, { active: true })`. */
export function deactivateUser(id: string): Promise<void> {
  return request(`/users/${id}`, { method: 'DELETE', auth: true })
}

/** Borrado físico real (UsersService.hardDelete) — a diferencia de
 * `deactivateUser`, esto no se puede deshacer. El backend rechaza con 409
 * si el usuario tiene historial asociado (ventas, caja, auditoría) o si
 * `id` es la propia sesión — acá solo se propaga ese error, la UI es
 * responsable de confirmar antes de llamar a esto. */
export function deleteUserPermanently(id: string): Promise<void> {
  return request(`/users/${id}/permanent`, { method: 'DELETE', auth: true })
}
