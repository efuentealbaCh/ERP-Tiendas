/**
 * Contraste WCAG 2.1 (regla de negocio 16/Accesibilidad del CLAUDE.md).
 * `business_profile.primary_color`/`secondary_color` los elige el dueño
 * del negocio libremente — el texto que va encima nunca se asume blanco,
 * se calcula cuál de blanco o casi-negro da más contraste contra lo que
 * el negocio haya elegido.
 */

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/

/** El campo de hex es texto libre (no solo el `<input type="color">`) —
 * mientras alguien tipea, el valor pasa por estados incompletos (`#4`,
 * `#4F46`) que no son un color válido todavía. */
export function isValidHex(hex: string): boolean {
  return HEX_PATTERN.test(hex)
}

/** El navegador siempre devuelve minúsculas desde `<input type="color">`,
 * pero los presets están en mayúsculas — sin normalizar, seleccionar un
 * preset y despues tocar el selector nativo puede dejar de "verse"
 * seleccionado aunque el color sea exactamente el mismo. */
export function normalizeHex(hex: string): string {
  return hex.toUpperCase()
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  const [R, G, B] = [channel(r), channel(g), channel(b)]
  return 0.2126 * R + 0.7152 * G + 0.0722 * B
}

/** Ratio de contraste WCAG entre dos colores hex, siempre ≥ 1. */
export function contrastRatio(hexA: string, hexB: string): number {
  const lA = relativeLuminance(hexToRgb(hexA))
  const lB = relativeLuminance(hexToRgb(hexB))
  const [lighter, darker] = lA > lB ? [lA, lB] : [lB, lA]
  return (lighter + 0.05) / (darker + 0.05)
}

/** Blanco o casi-negro, lo que dé más contraste contra `bgHex`. */
export function bestForeground(bgHex: string): '#FFFFFF' | '#18181B' {
  const white = '#FFFFFF'
  const black = '#18181B'
  return contrastRatio(bgHex, white) >= contrastRatio(bgHex, black) ? white : black
}

/** WCAG 2.1 AA para texto normal (no "grande") — el umbral que importa
 * para labels de botones y chips, que son texto chico. */
export const WCAG_AA_NORMAL_TEXT = 4.5
