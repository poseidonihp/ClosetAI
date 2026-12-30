import type { Garment, GarmentSlot } from '@closetai/shared-types';
import type { IGarmentImpact } from '../wardrobe-gaps/coverage/measure';

/** Lo que hace falta de la medición para elegir qué prendas se nombran. */
type PairingImpact = Pick<IGarmentImpact, 'bestOutfitGarmentIds' | 'pairedGarmentIds'>;

/**
 * Elige con qué prendas del clóset se dice que combina la candidata.
 * @remarks Primero el mejor conjunto; después, una prenda por categoría en cada ronda.
 * @remarks Por frecuencia a secas, cuatro tenis dejaban fuera todos los pantalones.
 * @param {PairingImpact} impact - Mejor conjunto y prendas ordenadas por frecuencia.
 * @param {readonly Garment[]} closet - Prendas que el usuario ya tiene.
 * @param {number} limit - Cuántas prendas se nombran como máximo.
 * @returns {string[]}
 */
export function selectPairedGarments(
  impact: PairingImpact,
  closet: readonly Garment[],
  limit: number,
): string[] {
  const slotById = new Map(closet.map(garment => [garment.id, garment.slot]));
  const inBestOutfit = new Set(impact.bestOutfitGarmentIds);
  const chosenBySlot = new Map<GarmentSlot, number>();
  const ranked: { id: string; round: number }[] = [];

  for (const id of new Set([...impact.bestOutfitGarmentIds, ...impact.pairedGarmentIds])) {
    const slot = slotById.get(id);
    if (slot) {
      const alreadyChosen = chosenBySlot.get(slot) ?? 0;
      ranked.push({ id, round: inBestOutfit.has(id) ? 0 : alreadyChosen });
      chosenBySlot.set(slot, alreadyChosen + 1);
    }
  }

  return ranked
    .sort((first, second) => first.round - second.round)
    .slice(0, limit)
    .map(entry => entry.id);
}
