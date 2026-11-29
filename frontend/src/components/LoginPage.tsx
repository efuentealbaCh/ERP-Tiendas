import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/contexts/AuthContext'
import { ApiError } from '@/lib/api'

export function LoginPage() {
  const { user, loading, login } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Mientras se resuelve la sesión inicial (`GET /auth/me` contra una
  // cookie de una visita anterior) no se sabe todavía si hay sesión —
  // mostrar el formulario en ese instante dejaría escribir contra un
  // estado que puede cambiar solo un instante después (ver AuthContext).
  if (loading) return null
  // Ya logueado (ej. volviste a /login con la sesión todavía viva) — no
  // tiene sentido mostrar el formulario de nuevo.
  if (user) return <Navigate to="/" replace />

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      await login(username, password)
    } catch (err) {
      // Mismo mensaje genérico que ya devuelve el backend (regla 21,
      // anti-enumeración) — no hay nada más específico que mostrar.
      setError(err instanceof ApiError ? err.message : 'No se pudo iniciar sesión.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form className="w-full max-w-sm space-y-5" onSubmit={handleSubmit}>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold">ERP-Tiendas</h1>
          <p className="text-sm text-muted-foreground">Iniciá sesión para continuar.</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="username">Usuario</Label>
          <Input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoFocus
            autoComplete="username"
            required
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Contraseña</Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? 'Ingresando…' : 'Ingresar'}
        </Button>
      </form>
    </div>
  )
}
