import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import type {
  Garment,
  PurchaseAdvice,
  PurchaseGarmentRef,
  PurchaseImpact,
  PurchaseMeasurement,
} from '@closetai/shared-types';
import { PurchaseCardComponent } from './purchase-card.component';
import type { IGarmentPreviewRequest } from './shopping.types';

const candidateId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const chino: PurchaseGarmentRef = {
  id: 'a1111111-1111-4111-8111-111111111111',
  name: 'Pantalón chino beige',
  slot: 'BOTTOM',
  colorName: 'Beige',
  colorHex: '#d8c9ae',
};
const blueShirt: PurchaseGarmentRef = {
  id: 'a2222222-2222-4222-8222-222222222222',
  name: 'Camisa azul',
  slot: 'TOP',
  colorName: 'Azul',
  colorHex: '#3a5f96',
};

const impact: PurchaseImpact = {
  unlockedOutfitsEstimate: 20,
  newLayerOutfitsEstimate: 0,
  matchingLayerOutfitsEstimate: 0,
  outfitsUsingItEstimate: 44,
  scoreGainPoints: 0,
  bestOutfitScore: 93,
  baselineBestScore: 95,
  bestOutfitScenarioLabel: 'Minimalista a 13 °C',
  newlyCoveredScenarioLabels: [],
  pairedGarmentIds: [],
  duplicateGarmentIds: [],
  matchedGapId: null,
};

const measurement: PurchaseMeasurement = {
  impact,
  garmentId: candidateId,
  verdict: 'RECOMMENDED',
  verdictReason: 'UNLOCKS_OUTFITS',
  pairedGarments: [chino],
  duplicateGarments: [blueShirt],
  note: null,
  canWriteAdvice: true,
  measureVersion: 'test',
  engineVersion: 'test',
};

/**
 * Candidata con los campos que lee la ficha.
 * @returns {Garment}
 */
function buildCandidate(): Garment {
  return {
    id: candidateId,
    name: 'Camisa de rayas',
    slot: 'TOP',
    garmentTypeName: 'Camisa casual',
    primaryColorHex: '#cfe0f0',
    primaryColorName: 'Azul claro',
    formality: 3,
    taggingStatus: 'SUGGESTED',
    ownership: 'CONSIDERED',
    photos: [],
    tagging: { usableForTagging: true, unusableReason: null, personVisible: false },
  } as unknown as Garment;
}

/**
 * Veredicto guardado antes de la medición de esta sesión.
 * @returns {PurchaseAdvice}
 */
function buildOldAdvice(): PurchaseAdvice {
  return {
    impact: { ...impact, unlockedOutfitsEstimate: 0 },
    id: 'd1111111-1111-4111-8111-111111111111',
    garmentId: candidateId,
    status: 'OPEN',
    verdict: 'CONDITIONAL',
    verdictReason: 'NO_IMPACT',
    headline: 'Déjala pasar.',
    reason: 'No cambia lo que ya puedes ponerte.',
    stylingNotes: [],
    alternative: null,
    pairedGarments: [],
    duplicateGarments: [],
    measureVersion: 'test',
    promptVersion: 'test',
    modelUsed: null,
    createdAt: '2026-08-05T00:00:00.000Z',
    resolvedAt: null,
  };
}

/**
 * Pinta la ficha con su veredicto y su medición.
 * @param {PurchaseAdvice | null} advice - Veredicto guardado, si lo hay.
 * @param {PurchaseMeasurement | null} measured - Medición de esta sesión.
 * @returns {Promise<ComponentFixture<PurchaseCardComponent>>}
 */
async function renderCard(
  advice: PurchaseAdvice | null,
  measured: PurchaseMeasurement | null,
): Promise<ComponentFixture<PurchaseCardComponent>> {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });
  const fixture = TestBed.createComponent(PurchaseCardComponent);
  fixture.componentRef.setInput('candidate', { advice, garment: buildCandidate() });
  fixture.componentRef.setInput('measurement', measured);
  await fixture.whenStable();
  return fixture;
}

/**
 * Pulsa el botón cuyo `data-test` empieza por ese prefijo.
 * @param {ComponentFixture<PurchaseCardComponent>} fixture - Ficha pintada.
 * @param {string} prefix - Principio del identificador de prueba.
 * @returns {void}
 */
function clickByTestId(fixture: ComponentFixture<PurchaseCardComponent>, prefix: string): void {
  const host = fixture.nativeElement as HTMLElement;
  host.querySelector<HTMLButtonElement>(`button[data-test^="${prefix}"]`)?.click();
}

describe('PurchaseCardComponent', () => {
  it('pide la vista previa de la prenda pulsada diciendo qué relación las une', async () => {
    const fixture = await renderCard(null, measurement);
    const requests: IGarmentPreviewRequest[] = [];
    fixture.componentInstance.garmentPreviewed.subscribe(request => requests.push(request));

    clickByTestId(fixture, 'action-previewpaired');
    clickByTestId(fixture, 'action-previewduplicate');

    expect(requests).toEqual([
      { garmentId: chino.id, context: 'Ya la tienes · combina con la que evalúas' },
      { garmentId: blueShirt.id, context: 'Ya la tienes · se parece a la que evalúas' },
    ]);
  });

  it('enseña la medición recién pedida aunque haya un veredicto guardado', async () => {
    const fixture = await renderCard(buildOldAdvice(), measurement);
    const text = (fixture.nativeElement as HTMLElement).textContent;

    expect(text).toContain('Te la recomiendo');
    expect(text).toContain(chino.name);
    expect(text).toContain('Este texto es de un veredicto anterior');
  });

  it('usa el veredicto guardado cuando no se ha medido en esta sesión', async () => {
    const fixture = await renderCard(buildOldAdvice(), null);
    const text = (fixture.nativeElement as HTMLElement).textContent;

    expect(text).toContain('Opcional');
    expect(text).not.toContain('Este texto es de un veredicto anterior');
  });

  it('dice primero cuántos conjuntos nuevos abre y luego si mejora la nota', async () => {
    const fixture = await renderCard(null, measurement);
    const numbers = [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll('.purchase-numbers'),
    ].map(line => line.textContent);

    expect(numbers).toEqual([
      'Te abre 20 conjuntos nuevos, de 44 en los que entra.',
      'No mejora tu nota: su mejor look saca 93 de 100 (minimalista a 13 °C) y el tuyo de hoy, 95.',
    ]);
  });

  it.each([
    [
      { scoreGainPoints: 1, bestOutfitScore: 96, baselineBestScore: 96 },
      'Mejora tu nota hasta 1 punto en otro estilo o clima; su mejor look saca 96',
    ],
    [
      { scoreGainPoints: 4, bestOutfitScore: 99, baselineBestScore: 95 },
      'Mejora tu nota: su mejor look saca 99',
    ],
    [{ scoreGainPoints: 0, bestOutfitScore: 95, baselineBestScore: 95 }, 'Mantiene tu mejor nota:'],
    [{ unlockedOutfitsEstimate: 0 }, 'No te abre conjuntos nuevos: entra en 44'],
    [{ unlockedOutfitsEstimate: 1 }, 'Te abre 1 conjunto nuevo,'],
    [
      { unlockedOutfitsEstimate: 0, newLayerOutfitsEstimate: 62, matchingLayerOutfitsEstimate: 28 },
      'Te abre 62 conjuntos nuevos cambiando la capa',
    ],
    [
      { unlockedOutfitsEstimate: 0, newLayerOutfitsEstimate: 62, matchingLayerOutfitsEstimate: 28 },
      'En 28 queda igual o mejor que tu mejor opción de hoy',
    ],
    [
      { unlockedOutfitsEstimate: 0, newLayerOutfitsEstimate: 5 },
      'En ninguno queda tan bien como tu mejor opción de hoy',
    ],
  ])('describe el impacto %o', async (overrides, expected) => {
    const fixture = await renderCard(null, { ...measurement, impact: { ...impact, ...overrides } });

    expect((fixture.nativeElement as HTMLElement).textContent).toContain(expected);
  });

  it('conserva la unidad de temperatura al citar el escenario', async () => {
    const fixture = await renderCard(null, measurement);

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('(minimalista a 13 °C)');
  });
});
