/** Todo lo que corta una línea, además de `\n`. */
const LINE_BREAKS = /\r\n|[\r\v\f\u0085\u2028\u2029]/g;

/**
 * Caracteres que no se ven: controles (salvo tabulación y salto de línea), de
 * formato (ancho cero, dirección del texto), sustitutos sueltos y los que
 * Unicode manda ignorar al dibujar (rellenos y selectores de variación). Un
 * nombre hecho de ellos parecería vacío, y PostgreSQL rechaza el nulo.
 */
const INVISIBLE =
  /(?![\t\n])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * Parte común de la limpieza. Compone en NFC al final, para que una letra y su
 * tilde se unan aunque un carácter invisible las separara.
 */
function strip(value: string): string {
  return value
    .replace(LINE_BREAKS, '\n')
    .replace(INVISIBLE, '')
    .normalize('NFC');
}

/**
 * Limpia un texto de una sola línea (nombres, etiquetas, direcciones): quita
 * los caracteres invisibles, deja un espacio entre palabras y elimina los
 * saltos de línea y los espacios de los bordes. No usar en claves.
 *
 * Quita también la unión de ancho cero y los selectores de variación, así que
 * un emoji compuesto queda separado en sus partes.
 *
 * Se aplica antes de validar, así que puede recibir cualquier cosa del JSON: lo
 * que no es texto se devuelve igual, para que la validación lo rechace.
 *
 * @returns el texto limpio; vacío si no había nada visible.
 */
export function cleanLine(value: string): string;
export function cleanLine<T>(value: T): T;
export function cleanLine(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return strip(value).replace(/\s+/g, ' ').trim();
}

/**
 * Limpia un texto de varias líneas (notas, descripciones, motivos): quita los
 * caracteres invisibles, unifica los saltos de línea, deja como máximo una
 * línea en blanco seguida y recorta los bordes y los finales de línea. Los
 * espacios y la sangría dentro del texto se conservan. No usar en claves.
 *
 * Como `cleanLine`, devuelve igual lo que no es texto.
 *
 * @returns el texto limpio; vacío si no había nada visible.
 */
export function cleanText(value: string): string;
export function cleanText<T>(value: T): T;
export function cleanText(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return (
    strip(value)
      .split('\n')
      // Con `trimEnd`, una línea con solo espacios cuenta como en blanco.
      .map((line) => line.trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

/**
 * Lo que cuenta como visible: letras, números, puntuación y símbolos, salvo el
 * braille en blanco (U+2800) y lo que Unicode manda no dibujar. Las categorías
 * dejan fuera los de uso privado, los no asignados y las marcas sueltas.
 */
const VISIBLE =
  /(?!⠀)(?!\p{Default_Ignorable_Code_Point})[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * Indica si el texto tiene al menos un carácter visible. Se usa después de
 * `cleanLine`: un nombre como «⠀» o una tilde suelta parece vacío.
 */
export function hasVisibleText(value: string): boolean {
  return VISIBLE.test(value);
}
