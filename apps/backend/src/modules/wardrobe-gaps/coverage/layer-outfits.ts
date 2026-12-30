import { coreGarments, draftKey, garmentSetKey } from '../../stylist/engine/outfit-draft';
import type { IScoredOutfit } from '../../stylist/engine/engine.types';

/** Conjuntos que crea una capa sobre bases que ya se podían armar. */
export interface ILayerOutfits {
  created: Set<string>;
  /** Los que puntúan al menos como la mejor opción de hoy con esa base. */
  matching: Set<string>;
}

/**
 * Anota los conjuntos nuevos que aparecen en un escenario al añadir una capa.
 * @remarks Toda capa crea conjuntos; `matching` dice en cuántos está a la altura.
 * @param {ILayerOutfits} outfits - Acumulador entre escenarios, que se rellena aquí.
 * @param {readonly IScoredOutfit[]} wearing - Conjuntos del escenario que llevan la capa.
 * @param {readonly IScoredOutfit[]} today - Conjuntos del escenario sin ella.
 * @returns {void}
 */
export function collectLayerOutfits(
  outfits: ILayerOutfits,
  wearing: readonly IScoredOutfit[],
  today: readonly IScoredOutfit[],
): void {
  const bestToday = bestScoreByCore(today);
  for (const outfit of wearing) {
    const currentBest = bestToday.get(coreKeyOf(outfit));
    if (currentBest !== undefined) {
      const key = draftKey(outfit.draft);
      outfits.created.add(key);
      if (outfit.engineScore >= currentBest) {
        outfits.matching.add(key);
      }
    }
  }
}

/**
 * Mejor nota que da hoy cada base.
 * @param {readonly IScoredOutfit[]} outfits - Conjuntos ya puntuados.
 * @returns {Map<string, number>}
 */
function bestScoreByCore(outfits: readonly IScoredOutfit[]): Map<string, number> {
  const best = new Map<string, number>();
  for (const outfit of outfits) {
    const key = coreKeyOf(outfit);
    best.set(key, Math.max(best.get(key) ?? 0, outfit.engineScore));
  }
  return best;
}

/**
 * Clave de la base del conjunto, sin capas ni accesorios.
 * @param {IScoredOutfit} outfit - Conjunto puntuado.
 * @returns {string}
 */
function coreKeyOf(outfit: IScoredOutfit): string {
  return garmentSetKey(coreGarments(outfit.draft).map(piece => piece.id));
}
