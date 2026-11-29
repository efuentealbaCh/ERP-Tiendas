import { useAuth } from '@/contexts/AuthContext'

/** Placeholder — todavía no hay un dashboard real que armar (POS, agenda,
 * etc. siguen siendo esqueletos, ver ROADMAP.md). Confirma que el login
 * funciona de punta a punta mientras existan más pantallas. */
export function HomePage() {
  const { user } = useAuth()

  return (
    <div className="mx-auto max-w-3xl space-y-2 p-6">
      <h1 className="text-lg font-semibold">Hola, {user?.username}</h1>
      <p className="text-sm text-muted-foreground">
        Sesión iniciada con el rol "{user?.role}".
      </p>
    </div>
  )
}
