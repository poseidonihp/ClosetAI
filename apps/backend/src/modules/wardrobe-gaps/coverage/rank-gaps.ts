import type { GapHypothesis, GarmentSlot } from '@closetai/shared-types';
import {
  competitiveScoreTolerance,
  maxGapsPerSlot,
  maxRankedHypotheses,
} from './coverage.constants';
import type { IWornOutfit } from './measure';

/**
 * Ordena las candidatas: primero lo que falta y, dentro, repartidas por el cuerpo.
 * @remarks Cada prenda ya elegida para una parte resta valor a la siguiente.
 * @param {readonly GapHypothesis[]} hypotheses - Candidatas que merecen la compra.
 * @returns {GapHypothesis[]}
 */
export function rankVaried(hypotheses: readonly GapHypothesis[]): GapHypothesis[] {
  const ranked: GapHypothesis[] = [];
  let remaining = [...hypotheses];

  while (ranked.length < maxRankedHypotheses && remaining.length > 0) {
    const essentials = remaining.filter(candidate => candidate.necessity === 'ESSENTIAL');
    const group = essentials.length > 0 ? essentials : remaining;
    const best = group.reduce((leader, candidate) =>
      variedPriority(candidate, ranked) > variedPriority(leader, ranked) ? candidate : leader,
    );
    ranked.push(best);
    remaining = remaining.filter(
      candidate => candidate !== best && countInSlot(ranked, candidate.slot) < maxGapsPerSlot,
    );
  }
  return ranked;
}

/**
 * Prioridad repartida entre las que ya hay para la misma parte del cuerpo.
 * @param {GapHypothesis} candidate - Candidata a colocar.
 * @param {readonly GapHypothesis[]} ranked - Candidatas ya colocadas.
 * @returns {number}
 */
function variedPriority(candidate: GapHypothesis, ranked: readonly GapHypothesis[]): number {
  return candidate.priorityScore / (1 + countInSlot(ranked, candidate.slot));
}

/**
 * Cuántas candidatas colocadas son de esa parte del cuerpo.
 * @param {readonly GapHypothesis[]} ranked - Candidatas ya colocadas.
 * @param {GarmentSlot} slot - Parte del cuerpo.
 * @returns {number}
 */
function countInSlot(ranked: readonly GapHypothesis[], slot: GarmentSlot): number {
  return ranked.filter(chosen => chosen.slot === slot).length;
}

/**
 * Entre los conjuntos casi tan buenos como el mejor, el que menos cuesta enseñar.
 * @param {readonly IWornOutfit[]} outfits - Conjuntos que llevan la candidata.
 * @param {(garmentId: string) => number} costOf - Lo que resta cada prenda que la acompaña.
 * @returns {IWornOutfit | null}
 */
export function pickOutfit(
  outfits: readonly IWornOutfit[],
  costOf: (garmentId: string) => number,
): IWornOutfit | null {
  const bestScore = Math.max(...outfits.map(outfit => outfit.engineScore));
  const totalCost = (outfit: IWornOutfit): number =>
    outfit.companionIds.reduce((total, garmentId) => total + costOf(garmentId), 0);
  const [chosen] = outfits
    .filter(outfit => outfit.engineScore >= bestScore - competitiveScoreTolerance)
    .sort(
      (first, second) =>
        totalCost(first) - totalCost(second) || second.engineScore - first.engineScore,
    );
  return chosen ?? null;
}
