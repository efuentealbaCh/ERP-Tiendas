import { cleanLine } from './text.js';

const COMBINING_TILDE = '\u0303';

/**
 * Clave para comparar nombres: ignora mayúsculas, tildes, diéresis y demás
 * marcas de las letras latinas, espacios sobrantes y caracteres invisibles. No
 * es para mostrar ni para guardar como nombre.
 *
 * La ñ se distingue de la n: en español es otra letra, no una n con tilde, y
 * cambia la palabra («Peña» y «Pena» son nombres distintos). La extensión
 * `unaccent` de PostgreSQL sí las iguala: no sirve para reproducir esta clave.
 */
export function nameKey(name: string): string {
  return (
    cleanLine(name)
      .toLowerCase()
      .normalize('NFD')
      // Solo letras latinas: en otros alfabetos la marca cambia la palabra.
      .replace(
        /(\p{Script=Latin})(\p{M}+)/gu,
        (_match, letter: string, marks: string) =>
          letter === 'n' && marks.includes(COMBINING_TILDE) ? 'ñ' : letter,
      )
      .normalize('NFC')
  );
}

/**
 * Indica si otro elemento ya usa el nombre, comparando con `nameKey`.
 *
 * @param name nombre propuesto.
 * @param items elementos entre los que el nombre no puede repetirse (por
 *   ejemplo, los productos de la categoría de destino).
 * @param ownId elemento que se está editando; siempre puede conservar su propio
 *   nombre. Si no está en `items` (cambia de categoría), se compara con todos.
 */
export function isNameTaken(
  name: string,
  items: readonly { readonly id: string; readonly name: string }[],
  ownId?: string,
): boolean {
  const key = nameKey(name);
  const sameName = items.filter((item) => nameKey(item.name) === key);
  return sameName.length > 0 && !sameName.some((item) => item.id === ownId);
}
