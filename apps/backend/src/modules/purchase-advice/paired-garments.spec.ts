import { describe, expect, it } from 'vitest';
import type { Garment, GarmentSlot } from '@closetai/shared-types';
import { makeGarment } from '../stylist/engine/engine.fixtures';
import { evaluatePurchase } from './evaluation';
import { selectPairedGarments } from './paired-garments';
import { makeCandidate, makeEvaluationInput } from './purchase-advice.fixtures';

const limit = 6;

/**
 * Crea varias prendas de una categoría con id legible.
 * @param {GarmentSlot} slot - Categoría de las prendas.
 * @param {number} count - Cuántas prendas crear.
 * @returns {Garment[]}
 */
function makeMany(slot: GarmentSlot, count: number): Garment[] {
  return Array.from({ length: count }, (_unused, index) =>
    makeGarment(`${slot}-${index + 1}`, `${slot} ${index + 1}`, slot, {
      formality: 3,
      weatherMinC: 0,
      weatherMaxC: 35,
    }),
  );
}

describe('selectPairedGarments', () => {
  const closet = [
    ...makeMany('FOOTWEAR', 4),
    ...makeMany('MID_LAYER', 2),
    ...makeMany('BOTTOM', 3),
  ];
  const byFrequency = [
    'MID_LAYER-1',
    'FOOTWEAR-1',
    'FOOTWEAR-2',
    'FOOTWEAR-3',
    'FOOTWEAR-4',
    'MID_LAYER-2',
    'BOTTOM-1',
    'BOTTOM-2',
  ];

  it('reparte por categoría en vez de llenar la lista de tenis', () => {
    const chosen = selectPairedGarments(
      { bestOutfitGarmentIds: [], pairedGarmentIds: byFrequency },
      closet,
      limit,
    );

    expect(chosen).toEqual([
      'MID_LAYER-1',
      'FOOTWEAR-1',
      'BOTTOM-1',
      'FOOTWEAR-2',
      'MID_LAYER-2',
      'BOTTOM-2',
    ]);
  });

  it('pone delante el mejor conjunto entero aunque sus prendas salgan poco', () => {
    const best = ['BOTTOM-3', 'FOOTWEAR-4'];

    const chosen = selectPairedGarments(
      { bestOutfitGarmentIds: best, pairedGarmentIds: [...byFrequency, 'BOTTOM-3'] },
      closet,
      limit,
    );

    expect(chosen.slice(0, best.length)).toEqual(best);
    expect(chosen).toContain('MID_LAYER-1');
    expect(new Set(chosen).size).toBe(limit);
  });

  it('se salta una prenda que ya no está en el clóset', () => {
    const chosen = selectPairedGarments(
      { bestOutfitGarmentIds: ['borrada'], pairedGarmentIds: ['BOTTOM-1'] },
      closet,
      limit,
    );

    expect(chosen).toEqual(['BOTTOM-1']);
  });
});

describe('evaluatePurchase - con qué combina', () => {
  it('nombra pantalones aunque haya más pantalones que tenis', () => {
    const closet = [
      ...makeMany('BOTTOM', 7),
      ...makeMany('FOOTWEAR', 4),
      ...makeMany('MID_LAYER', 2),
      ...makeMany('TOP', 2),
    ];
    const slotById = new Map(closet.map(garment => [garment.id, garment.slot]));
    const candidate = makeCandidate('Camisa de rayas', 'TOP', {
      formality: 3,
      weatherMinC: 0,
      weatherMaxC: 35,
    });

    const { impact } = evaluatePurchase(makeEvaluationInput(candidate, { closet }));
    const slots = new Set(impact?.pairedGarmentIds.map(id => slotById.get(id)));

    expect(slots).toEqual(new Set(['BOTTOM', 'FOOTWEAR', 'MID_LAYER']));
    expect(impact?.pairedGarmentIds).toEqual(
      expect.arrayContaining(impact?.bestOutfitGarmentIds ?? ['sin mejor conjunto']),
    );
  });
});
