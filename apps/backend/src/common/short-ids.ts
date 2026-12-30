/** Id corto suelto, con o sin comillas invertidas: "g2" o "`b1`". */
const shortIdPattern = /`?\b([gbh]\d{1,2})\b`?/g;
/** Id que acompaña entre paréntesis a un nombre ya escrito: " (g2)". */
const parenthesizedIdPattern = / ?\(`?[gbh]\d{1,2}`?\)/g;

/**
 * Cambia los ids cortos que se le escapan al modelo por el nombre real.
 * @remarks El prompt ya los prohíbe en el texto; esto es la garantía.
 * @param {string} text - Texto redactado por el modelo.
 * @param {ReadonlyMap<string, string>} namesByShortId - Id corto → nombre visible.
 * @returns {string}
 */
export function replaceShortIds(text: string, namesByShortId: ReadonlyMap<string, string>): string {
  return text
    .replace(parenthesizedIdPattern, '')
    .replace(shortIdPattern, (match, shortId: string) => namesByShortId.get(shortId) ?? match);
}
