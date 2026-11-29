import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getAdminKey, setAdminKey } from '@/lib/api'

/**
 * No valida la key contra el backend acá — solo la guarda y muestra a
 * `children`. Si el backend la rechaza (401), `clearAdminKey()` dispara
 * el evento `admin-key-cleared` y este componente vuelve a pedirla.
 */
export function AdminKeyGate({ children }: { children: ReactNode }) {
  const [hasKey, setHasKey] = useState(() => getAdminKey() !== null)
  const [input, setInput] = useState('')

  useEffect(() => {
    const onCleared = () => setHasKey(false)
    window.addEventListener('admin-key-cleared', onCleared)
    return () => window.removeEventListener('admin-key-cleared', onCleared)
  }, [])

  if (hasKey) return <>{children}</>

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setAdminKey(input)
    setHasKey(true)
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form className="w-full max-w-sm space-y-5" onSubmit={handleSubmit}>
        <div className="space-y-1.5">
          <h1 className="text-lg font-semibold">Panel de administración</h1>
          <p className="text-sm text-muted-foreground">
            Ingresá la clave de operador para continuar.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="admin-key">Clave de administrador</Label>
          <Input
            id="admin-key"
            type="password"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            autoFocus
            required
          />
        </div>
        <Button type="submit" className="w-full">
          Entrar
        </Button>
      </form>
    </div>
  )
}
