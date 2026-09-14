import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isValidHex, normalizeHex } from '@/lib/contrast'

interface ColorFieldProps {
  id: string
  label: string
  /** Color confirmado — el que se usa en la vista previa y se guarda. */
  value: string
  onChange: (hex: string) => void
}

/**
 * El hex se puede tipear a mano, no solo elegir con el selector nativo —
 * mientras alguien escribe, pasa por estados incompletos (`#4`, `#4F46`)
 * que no son un color válido todavía. `draft` siempre refleja lo tipeado
 * (el input nunca "se traba"), pero `value` — lo que ve la vista previa y
 * lo que se termina guardando — solo se actualiza cuando el hex ya es
 * válido de los 6 dígitos.
 */
export function ColorField({ id, label, value, onChange }: ColorFieldProps) {
  const [draft, setDraft] = useState(value)
  const [syncedValue, setSyncedValue] = useState(value)

  // Si `value` cambia desde afuera (se eligió un preset, o cargó el
  // perfil real), el draft tiene que reflejar eso, no lo último tipeado.
  // Ajustar el estado durante el render (en vez de un useEffect) evita
  // el render extra en cascada — patrón recomendado por React para
  // "resetear estado cuando cambia una prop".
  if (value !== syncedValue) {
    setSyncedValue(value)
    setDraft(value)
  }

  function commit(next: string) {
    setDraft(next)
    if (isValidHex(next)) onChange(normalizeHex(next))
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="color"
          value={isValidHex(draft) ? draft : value}
          onChange={(e) => commit(e.target.value)}
          className="h-9 w-12 shrink-0 cursor-pointer rounded border border-input"
        />
        <Input
          value={draft}
          onChange={(e) => commit(e.target.value)}
          className="font-mono text-sm"
          aria-label={`${label} en hexadecimal`}
        />
      </div>
    </div>
  )
}
