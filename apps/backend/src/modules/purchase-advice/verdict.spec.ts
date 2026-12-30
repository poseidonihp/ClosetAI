import { describe, expect, it } from 'vitest';
import { minimalistProfile } from '../wardrobe-gaps/coverage/coverage.fixtures';
import type { IGarmentImpact } from '../wardrobe-gaps/coverage/measure';
import { makeCandidate } from './purchase-advice.fixtures';
import type { IVerdictContext } from './purchase-advice.types';
import { decideVerdict } from './verdict';

/**
 * Contexto de una prenda que entra en conjuntos sin abrir ninguno.
 * @param {Partial<IGarmentImpact>} impact - Números que el caso fija.
 * @param {Partial<IVerdictContext>} [overrides] - Resto del contexto.
 * @returns {IVerdictContext}
 */
function makeContext(
  impact: Partial<IGarmentImpact>,
  overrides: Partial<IVerdictContext> = {},
): IVerdictContext {
  return {
    candidate: makeCandidate('Camisa de rayas', 'TOP'),
    profile: minimalistProfile(),
    duplicateGarmentIds: [],
    matchedGapId: null,
    impact: {
      unlockedOutfitsEstimate: 0,
      newLayerOutfitsEstimate: 0,
      matchingLayerOutfitsEstimate: 0,
      outfitsUsingItEstimate: 44,
      competitiveOutfits: [],
      newlyCoveredScenarioIds: [],
      scoreGain: 0,
      bestOutfitScore: 95,
      baselineBestScore: 95,
      bestOutfitScenarioId: 's1',
      bestOutfitGarmentIds: [],
      pairedGarmentIds: [],
      ...impact,
    },
    ...overrides,
  };
}

describe('decideVerdict - conjuntos nuevos y nota', () => {
  it('recomienda si abre conjuntos nuevos y mantiene la mejor nota', () => {
    const context = makeContext({ unlockedOutfitsEstimate: 26 });

    expect(decideVerdict(context)).toEqual({
      verdict: 'RECOMMENDED',
      reason: 'UNLOCKS_OUTFITS',
    });
  });

  it('la deja en opcional si abre conjuntos nuevos pero ninguno llega a tu nota', () => {
    const context = makeContext({ unlockedOutfitsEstimate: 20, bestOutfitScore: 93 });

    expect(decideVerdict(context)).toEqual({
      verdict: 'CONDITIONAL',
      reason: 'UNLOCKS_WEAKER_OUTFITS',
    });
  });

  it('la recomienda si mejora la nota en otro escenario', () => {
    const context = makeContext({
      unlockedOutfitsEstimate: 20,
      bestOutfitScore: 93,
      scoreGain: 2,
    });

    expect(decideVerdict(context).reason).toBe('UNLOCKS_OUTFITS');
  });

  it('sigue en opcional si no abre ningún conjunto', () => {
    expect(decideVerdict(makeContext({}))).toEqual({
      verdict: 'CONDITIONAL',
      reason: 'NO_IMPACT',
    });
  });

  it('no dice que un duplicado no aporta nada cuando sí abre conjuntos', () => {
    const context = makeContext(
      { unlockedOutfitsEstimate: 3, bestOutfitScore: 90 },
      { duplicateGarmentIds: ['a1111111-1111-4111-8111-111111111111'] },
    );

    expect(decideVerdict(context).reason).toBe('UNLOCKS_WEAKER_OUTFITS');
  });
});

describe('decideVerdict - capas', () => {
  it('no recomienda una capa sólo porque crea conjuntos: todas los crean', () => {
    const context = makeContext({ newLayerOutfitsEstimate: 62, matchingLayerOutfitsEstimate: 28 });

    expect(decideVerdict(context)).toEqual({
      verdict: 'CONDITIONAL',
      reason: 'UNLOCKS_WEAKER_OUTFITS',
    });
  });

  it('recomienda la capa que sube tu mejor nota, aunque sea un punto', () => {
    const context = makeContext({ newLayerOutfitsEstimate: 62, scoreGain: 1 });

    expect(decideVerdict(context)).toEqual({
      verdict: 'RECOMMENDED',
      reason: 'IMPROVES_SCORE',
    });
  });
});
