import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'

/**
 * Gate de sesión para rutas del área de empleados. El chequeo real de
 * autorización vive en el backend (`AuthGuard`/`RoleGuard`, regla 21) —
 * esto es solo UX: evita mostrarle a alguien un formulario que el
 * backend va a rechazar, no reemplaza la protección real.
 *
 * @param role si se pasa, además exige que `user.role` coincida
 *   exactamente (mismo criterio hardcodeado-por-nombre que el backend,
 *   ver limitación conocida en CLAUDE.md regla 13).
 */
export function RequireAuth({ children, role }: { children: ReactNode; role?: string }) {
  const { user, loading } = useAuth()

  if (loading) return null
  if (!user) return <Navigate to="/login" replace />
  if (role && user.role !== role) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <p className="text-sm text-muted-foreground">
          No tenés permiso para ver esta sección (requiere rol "{role}").
        </p>
      </div>
    )
  }

  return <>{children}</>
}
