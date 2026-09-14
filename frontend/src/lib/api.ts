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

interface RequestOptions extends RequestInit {
  /** Adjunta `x-admin-key` desde sessionStorage — rutas bajo AdminKeyGuard. */
  admin?: boolean
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { admin, ...init } = options
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')

  if (admin) {
    const key = getAdminKey()
    if (key) headers.set('x-admin-key', key)
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers })

  if (!res.ok) {
    // 401 en una ruta admin: la key guardada ya no sirve (o nunca se
    // puso), se limpia para que la pantalla vuelva a pedirla.
    if (res.status === 401 && admin) clearAdminKey()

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
