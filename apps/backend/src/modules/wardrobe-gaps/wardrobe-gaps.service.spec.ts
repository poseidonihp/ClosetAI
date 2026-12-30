import { describe, expect, it } from 'vitest';
import { WardrobeGapsService } from './wardrobe-gaps.service';

/**
 * La ficha de una brecha guardada, también las de antes de distinguir necesidades.
 */

type GapRow = Parameters<typeof WardrobeGapsService.toDto>[0];

/**
 * Fila guardada con el snapshot que indique el caso.
 * @param {GapRow['analysisSnapshot']} analysisSnapshot - Json guardado con la brecha.
 * @returns {GapRow}
 */
function makeRow(analysisSnapshot: GapRow['analysisSnapshot']): GapRow {
  const now = new Date('2026-12-23T12:00:00.000Z');
  return {
    analysisSnapshot,
    id: 'a1111111-1111-4111-8111-111111111111',
    userId: 'a2222222-2222-4222-8222-222222222222',
    status: 'OPEN',
    priority: 1,
    slot: 'FOOTWEAR',
    garmentTypeId: 'a3333333-3333-4333-8333-333333333333',
    garmentType: { name: 'Mocasines' },
    colorName: 'Marrón',
    colorHex: '#5c4033',
    formality: 4,
    description: 'mocasines marrones',
    reason: 'Todo tu calzado son tenis.',
    unlockedOutfitsEstimate: 0,
    referenceBrands: { luxury: [], affordable: [] },
    coverageVersion: 'test',
    promptVersion: 'test',
    modelUsed: null,
    jobId: null,
    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
  };
}

describe('WardrobeGapsService.toDto', () => {
  it('lee del snapshot si la prenda era una mejora', () => {
    const gap = WardrobeGapsService.toDto(makeRow({ hypothesis: { necessity: 'UPGRADE' } }));

    expect(gap.necessity).toBe('UPGRADE');
  });

  it('una brecha anterior, sin ese dato, se trata como necesidad', () => {
    expect(WardrobeGapsService.toDto(makeRow({ hypothesis: { id: 'h1' } })).necessity).toBe(
      'ESSENTIAL',
    );
    expect(WardrobeGapsService.toDto(makeRow(null)).necessity).toBe('ESSENTIAL');
  });
});
