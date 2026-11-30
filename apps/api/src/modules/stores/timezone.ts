/**
 * Nombre de zona IANA (`Región/Ciudad`) o `UTC`. `Intl` admite además
 * desfases (`+03:00`) y siglas, que no sirven para guardar un local.
 */
const ZONE_NAME = /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/;

/**
 * @returns La zona como se guarda, o `null` si no es válida. Solo corrige las
 * mayúsculas: un alias válido se guarda como se escribió, porque `Intl` puede
 * devolver su nombre antiguo.
 */
export function parseTimezone(value: string): string | null {
  if (!ZONE_NAME.test(value)) return null;
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat('en-US', {
      timeZone: value,
    }).resolvedOptions().timeZone;
  } catch (error) {
    // `RangeError` es la forma de `Intl` de decir que la zona no existe.
    if (error instanceof RangeError) return null;
    throw error;
  }
  return resolved.toLowerCase() === value.toLowerCase() ? resolved : value;
}
