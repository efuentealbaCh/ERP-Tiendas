import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AdminKeyGate } from '@/components/AdminKeyGate'
import { AppShell } from '@/components/AppShell'
import { BrandingSettings } from '@/components/BrandingSettings'
import { HomePage } from '@/components/HomePage'
import { LoginPage } from '@/components/LoginPage'
import { RequireAuth } from '@/components/RequireAuth'
import { UsersManagement } from '@/components/UsersManagement'
import { ADMIN_ROLE_NAME, AuthProvider } from '@/contexts/AuthContext'

/**
 * Dos sistemas de auth distintos y a propósito separados (ver CLAUDE.md
 * regla 21 y ROADMAP): la sesión de empleado (`AuthProvider`/cookie
 * httpOnly) cubre el uso diario; `AdminKeyGate` (key de operador, regla 7)
 * queda *solo* para `/admin/branding` — configuración del negocio, no
 * gestión de usuarios ni operación normal.
 */
function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          <Route
            element={
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            }
          >
            <Route path="/" element={<HomePage />} />
            <Route
              path="/users"
              element={
                <RequireAuth role={ADMIN_ROLE_NAME}>
                  <UsersManagement />
                </RequireAuth>
              }
            />
          </Route>

          <Route
            path="/admin/branding"
            element={
              <AdminKeyGate>
                <BrandingSettings />
              </AdminKeyGate>
            }
          />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
