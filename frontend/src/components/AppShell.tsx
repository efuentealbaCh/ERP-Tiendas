import { Link, Outlet } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { ADMIN_ROLE_NAME, useAuth } from '@/contexts/AuthContext'

/** Layout de la zona autenticada: nav simple + botón de logout. El menú
 * real (según módulos habilitados × rol del usuario, ver CLAUDE.md) se
 * arma más adelante — hoy solo hay una pantalla real (`Usuarios`) además
 * del home. */
export function AppShell() {
  const { user, logout } = useAuth()

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b px-6 py-3">
        <nav className="flex items-center gap-4 text-sm">
          <Link to="/" className="font-semibold">
            ERP-Tiendas
          </Link>
          {user?.role === ADMIN_ROLE_NAME && (
            <Link to="/users" className="text-muted-foreground hover:text-foreground">
              Usuarios
            </Link>
          )}
        </nav>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>
            {user?.username} · {user?.role}
          </span>
          <Button size="sm" variant="outline" onClick={() => void logout()}>
            Cerrar sesión
          </Button>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  )
}
