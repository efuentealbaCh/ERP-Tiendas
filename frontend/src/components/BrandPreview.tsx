import { bestForeground, contrastRatio, WCAG_AA_NORMAL_TEXT } from '@/lib/contrast'

interface BrandPreviewProps {
  businessName: string
  primaryColor: string
  secondaryColor: string
}

/**
 * Mini-mockup usando los colores tal cual están en el formulario, con el
 * mismo cálculo de contraste que la vitrina de paletas — así se ve en
 * vivo si la combinación elegida pasa WCAG 2.1 AA, antes de guardar.
 */
export function BrandPreview({ businessName, primaryColor, secondaryColor }: BrandPreviewProps) {
  const primaryFg = bestForeground(primaryColor)
  const secondaryFg = bestForeground(secondaryColor)
  const primaryRatio = contrastRatio(primaryColor, primaryFg)
  const secondaryRatio = contrastRatio(secondaryColor, secondaryFg)
  const initials = (businessName || 'ET').trim().slice(0, 2).toUpperCase()

  return (
    <div className="space-y-3 rounded-xl border border-border bg-white p-5">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-neutral-900">{businessName || 'Tu negocio'}</span>
        <span
          className="grid h-8 w-8 place-items-center rounded-full font-mono text-xs font-semibold"
          style={{ background: primaryColor, color: primaryFg }}
        >
          {initials}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded-md px-4 py-2 text-sm font-semibold"
          style={{ background: primaryColor, color: primaryFg }}
        >
          Registrar venta
        </button>
        <span
          className="inline-flex items-center rounded-md px-3 py-2 font-mono text-sm font-semibold"
          style={{ background: secondaryColor, color: secondaryFg }}
        >
          $128.450
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-2 pt-1 text-xs">
        <ContrastRow label="Primario" ratio={primaryRatio} />
        <ContrastRow label="Secundario" ratio={secondaryRatio} />
      </dl>
    </div>
  )
}

function ContrastRow({ label, ratio }: { label: string; ratio: number }) {
  const pass = ratio >= WCAG_AA_NORMAL_TEXT
  return (
    <div className="flex items-center justify-between rounded border border-border px-2.5 py-1.5">
      <span className="text-neutral-600">{label}</span>
      <span className={`font-mono font-medium ${pass ? 'text-emerald-600' : 'text-red-600'}`}>
        {ratio.toFixed(2)}:1 {pass ? 'AA ✓' : 'AA ✗'}
      </span>
    </div>
  )
}
