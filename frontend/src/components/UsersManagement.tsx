import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  ApiError,
  createUser,
  deleteUserPermanently,
  getRoles,
  getUsers,
  updateUser,
  type Role,
  type User,
} from '@/lib/api'
import { useAuth } from '@/contexts/AuthContext'

/**
 * CRUD de usuarios/roles — backend ya restringe todo a rol "Administrador"
 * (`RequireRole`, regla 21); `RequireAuth role="Administrador"` en el
 * router evita mostrar el formulario a quien no puede usarlo, pero la
 * autorización real es la del backend, no esta pantalla.
 */
export function UsersManagement() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [hardDeleteError, setHardDeleteError] = useState<string | null>(null)

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [roleId, setRoleId] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function loadUsers() {
    setLoading(true)
    setLoadError(null)
    try {
      setUsers(await getUsers())
    } catch (error) {
      setLoadError(error instanceof ApiError ? error.message : 'No se pudo cargar la lista.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadUsers()
    getRoles()
      .then((rolesRes) => {
        setRoles(rolesRes)
        // Precarga el primer rol disponible en el form de alta, para no
        // arrancar con un <select> vacío si ya hay roles creados.
        setRoleId((current) => current || (rolesRes[0]?.id ?? ''))
      })
      .catch(() => {
        // No es fatal para la pantalla: la tabla de usuarios igual carga.
        // El form de alta simplemente queda sin roles para elegir (el
        // botón "Crear usuario" ya se deshabilita con `roles.length === 0`).
      })
  }, [])

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    setSubmitting(true)
    try {
      await createUser({ username, password, roleId })
      setUsername('')
      setPassword('')
      // Crear un usuario no cambia la lista de roles — solo hace falta
      // refrescar la tabla de usuarios.
      await loadUsers()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'No se pudo crear el usuario.')
    } finally {
      setSubmitting(false)
    }
  }

  async function toggleActive(user: User) {
    // Optimista: el backend es la fuente de verdad real, pero no tiene
    // sentido esperar el round-trip para que el botón cambie de estado.
    setUsers((prev) =>
      prev.map((u) => (u.id === user.id ? { ...u, active: !u.active } : u)),
    )
    try {
      await updateUser(user.id, { active: !user.active })
    } catch {
      // Revierte si el backend rechazó el cambio.
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, active: user.active } : u)),
      )
    }
  }

  /**
   * Borrado permanente — a diferencia de `toggleActive` (soft-delete,
   * reversible), esto no tiene vuelta atrás, así que no va optimista: se
   * espera la confirmación del backend antes de sacar la fila de la lista.
   * El backend igual rechaza con 409 la auto-eliminación (ver
   * `UsersService.hardDelete`) — el botón oculto en la propia fila es solo
   * UX, no la protección real.
   */
  async function handleHardDelete(user: User) {
    const confirmed = window.confirm(
      `¿Eliminar PERMANENTEMENTE a "${user.username}"? Esta acción no se puede deshacer. ` +
        'Si el usuario tiene historial asociado (ventas, caja, auditoría), el backend va a rechazarlo.',
    )
    if (!confirmed) return

    setHardDeleteError(null)
    setDeletingId(user.id)
    try {
      await deleteUserPermanently(user.id)
      setUsers((prev) => prev.filter((u) => u.id !== user.id))
    } catch (error) {
      setHardDeleteError(
        error instanceof ApiError ? error.message : 'No se pudo eliminar el usuario.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <div>
        <h1 className="text-lg font-semibold">Gestión de usuarios</h1>
        <p className="text-sm text-muted-foreground">
          Crear cuentas de empleado y asignarles un rol. Solo accesible para "Administrador".
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Nuevo usuario</CardTitle>
          <CardDescription>El password debe tener al menos 8 caracteres, con letras y números.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleCreate}>
            <div className="space-y-1.5">
              <Label htmlFor="new-username">Usuario</Label>
              <Input
                id="new-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password">Contraseña</Label>
              <Input
                id="new-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-role">Rol</Label>
              <select
                id="new-role"
                className="h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                required
              >
                {roles.length === 0 && <option value="">No hay roles creados todavía</option>}
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </div>
            {formError && (
              <p role="alert" className="text-sm text-destructive sm:col-span-2">
                {formError}
              </p>
            )}
            <Button type="submit" disabled={submitting || roles.length === 0} className="sm:col-span-2">
              {submitting ? 'Creando…' : 'Crear usuario'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Usuarios existentes</CardTitle>
        </CardHeader>
        <CardContent>
          {loading && <p className="text-sm text-muted-foreground">Cargando…</p>}
          {loadError && (
            <p role="alert" className="text-sm text-destructive">
              {loadError}
            </p>
          )}
          {hardDeleteError && (
            <p role="alert" className="text-sm text-destructive">
              {hardDeleteError}
            </p>
          )}
          {!loading && !loadError && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Usuario</TableHead>
                  <TableHead>Rol</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>{user.username}</TableCell>
                    <TableCell>{user.role.name}</TableCell>
                    <TableCell>
                      {user.active ? (
                        <span className="text-sm text-foreground">Activo</span>
                      ) : (
                        <span className="text-sm text-muted-foreground">Inactivo</span>
                      )}
                    </TableCell>
                    <TableCell className="space-x-2">
                      <Button size="sm" variant="outline" onClick={() => void toggleActive(user)}>
                        {user.active ? 'Desactivar' : 'Reactivar'}
                      </Button>
                      {user.id !== currentUser?.id && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={deletingId === user.id}
                          onClick={() => void handleHardDelete(user)}
                        >
                          {deletingId === user.id ? 'Eliminando…' : 'Eliminar permanentemente'}
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {users.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No hay usuarios todavía.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
