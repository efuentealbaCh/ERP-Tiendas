import { AdminKeyGate } from '@/components/AdminKeyGate'
import { BrandingSettings } from '@/components/BrandingSettings'

// Única pantalla por ahora — no hay router todavía. Se agrega cuando
// exista una segunda página real, no antes (cambio mínimo necesario).
function App() {
  return (
    <AdminKeyGate>
      <BrandingSettings />
    </AdminKeyGate>
  )
}

export default App
