import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiError, getBusinessProfile, updateBusinessProfile, type BusinessProfile } from '@/lib/api'
import { normalizeHex } from '@/lib/contrast'
import { THEME_PRESETS } from '@/lib/theme-presets'
import { BrandPreview } from './BrandPreview'
import { ColorField } from './ColorField'

const DEFAULT_PRIMARY = THEME_PRESETS[0].primaryColor
const DEFAULT_SECONDARY = THEME_PRESETS[0].secondaryColor

/** Pantalla real de `business_profile` — GET al montar, PATCH al guardar,
 * contra el AdminController protegido por AdminKeyGuard (ver AdminKeyGate). */
export function BrandingSettings() {
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const [businessName, setBusinessName] = useState('')
  const [legalName, setLegalName] = useState('')
  const [taxId, setTaxId] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [address, setAddress] = useState('')
  const [primaryColor, setPrimaryColor] = useState(DEFAULT_PRIMARY)
  const [secondaryColor, setSecondaryColor] = useState(DEFAULT_SECONDARY)

  useEffect(() => {
    getBusinessProfile()
      .then((profile) => {
        if (profile) applyProfile(profile)
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : 'No se pudo cargar la configuración.')
      })
      .finally(() => setLoading(false))
  }, [])

  function applyProfile(profile: BusinessProfile) {
    setBusinessName(profile.businessName)
    setLegalName(profile.legalName ?? '')
    setTaxId(profile.taxId ?? '')
    setPhone(profile.phone ?? '')
    setEmail(profile.email ?? '')
    setAddress(profile.address ?? '')
    setPrimaryColor(profile.primaryColor ?? DEFAULT_PRIMARY)
    setSecondaryColor(profile.secondaryColor ?? DEFAULT_SECONDARY)
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    setSavedAt(null)
    try {
      // Los campos opcionales van siempre con su valor actual, nunca
      // `|| undefined` — si eso convirtiera un string vacío en `undefined`,
      // la key se omite del JSON y el PATCH nunca alcanza a limpiar un
      // valor ya guardado (Object.assign no toca lo que no viene en el body).
      const profile = await updateBusinessProfile({
        businessName,
        legalName,
        taxId,
        phone,
        email,
        address,
        primaryColor,
        secondaryColor,
      })
      applyProfile(profile)
      setSavedAt(new Date().toLocaleTimeString('es-CL'))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="p-8 text-sm text-muted-foreground">Cargando configuración…</div>
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Marca del negocio</h1>
        <p className="text-sm text-muted-foreground">
          Nombre, contacto y colores — se usa en todo el sistema, incluida la pantalla de login.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-600/30 bg-red-600/5 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {savedAt && !error && (
        <div className="rounded-md border border-emerald-600/30 bg-emerald-600/5 px-4 py-3 text-sm text-emerald-700">
          Guardado a las {savedAt}.
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Datos del negocio</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="business-name">Nombre comercial *</Label>
                <Input
                  id="business-name"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="legal-name">Razón social</Label>
                <Input id="legal-name" value={legalName} onChange={(e) => setLegalName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-id">RUT</Label>
                <Input id="tax-id" value={taxId} onChange={(e) => setTaxId(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">Teléfono</Label>
                <Input id="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="address">Dirección</Label>
                <Input id="address" value={address} onChange={(e) => setAddress(e.target.value)} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Colores de marca</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <p className="mb-2.5 text-sm text-muted-foreground">
                  Elegí un tema de partida o ajustá los colores libremente abajo.
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {THEME_PRESETS.map((preset) => {
                    // normalizeHex: <input type="color"> siempre devuelve
                    // minúsculas, los presets están en mayúsculas — sin
                    // esto, tocar el selector nativo con el mismo color
                    // de un preset lo deja de marcar como seleccionado.
                    const active =
                      preset.primaryColor === normalizeHex(primaryColor) &&
                      preset.secondaryColor === normalizeHex(secondaryColor)
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setPrimaryColor(preset.primaryColor)
                          setSecondaryColor(preset.secondaryColor)
                        }}
                        aria-pressed={active}
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          active ? 'border-neutral-900' : 'border-border hover:border-neutral-400'
                        }`}
                      >
                        <span className="mb-2 flex gap-1.5">
                          <span
                            className="h-5 w-5 rounded-full border border-black/5"
                            style={{ background: preset.primaryColor }}
                          />
                          <span
                            className="h-5 w-5 rounded-full border border-black/5"
                            style={{ background: preset.secondaryColor }}
                          />
                        </span>
                        <span className="block text-sm font-medium">{preset.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <ColorField id="primary-color" label="Color primario" value={primaryColor} onChange={setPrimaryColor} />
                <ColorField
                  id="secondary-color"
                  label="Color secundario"
                  value={secondaryColor}
                  onChange={setSecondaryColor}
                />
              </div>
            </CardContent>
          </Card>

          <Button onClick={handleSave} disabled={saving || !businessName.trim()}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        </div>

        <div className="space-y-2">
          <p className="text-sm font-medium">Vista previa</p>
          <BrandPreview
            businessName={businessName}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
          />
        </div>
      </div>
    </div>
  )
}
