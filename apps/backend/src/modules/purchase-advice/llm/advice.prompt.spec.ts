import { describe, expect, it } from 'vitest';
import { engineVersion } from '../../stylist/engine/engine.constants';
import { measureVersion, type PurchaseMeasurement } from '@closetai/shared-types';
import { minimalistProfile } from '../../wardrobe-gaps/coverage/coverage.fixtures';
import { makeCandidate } from '../purchase-advice.fixtures';
import {
  adviceInstructions,
  buildAdvicePrompt,
  type IAdvicePromptGap,
  type IAdvicePromptGarment,
  type IAdvicePromptInput,
} from './advice.prompt.v3';

/**
 * El prompt del veredicto: que el modelo no repita lo que ya está en pantalla,
 * que hable de prendas por su nombre y que no se invente ninguna compra.
 */

const jean: IAdvicePromptGarment = {
  shortId: 'g1',
  name: 'Jean azul',
  typeName: 'Jean',
  slotLabel: 'parte de abajo',
  colorName: 'Azul',
  patternLabel: 'liso',
  formality: 2,
};

const coatGap: IAdvicePromptGap = {
  shortId: 'b1',
  description: 'abrigo de lana gris',
  slot: 'OUTERWEAR',
  formality: 3,
  priority: 1,
  unlockedOutfitsEstimate: 4,
};

/**
 * Medición ya resuelta, con los números que el modelo puede citar.
 * @returns {PurchaseMeasurement}
 */
function makeMeasurement(): PurchaseMeasurement {
  return {
    garmentId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    verdict: 'CONDITIONAL',
    verdictReason: 'NO_IMPACT',
    impact: {
      unlockedOutfitsEstimate: 0,
      newLayerOutfitsEstimate: 0,
      matchingLayerOutfitsEstimate: 0,
      outfitsUsingItEstimate: 2,
      scoreGainPoints: 1,
      bestOutfitScore: 82,
      baselineBestScore: 84,
      bestOutfitScenarioLabel: 'Minimalista a 18 °C',
      newlyCoveredScenarioLabels: [],
      pairedGarmentIds: [],
      duplicateGarmentIds: [],
      matchedGapId: null,
    },
    pairedGarments: [],
    duplicateGarments: [],
    note: null,
    canWriteAdvice: true,
    measureVersion,
    engineVersion,
  };
}

/**
 * Entrada del prompt con lo que el caso necesite cambiar.
 * @param {Partial<IAdvicePromptInput>} [overrides] - Campos que el caso fija.
 * @returns {IAdvicePromptInput}
 */
function makeInput(overrides: Partial<IAdvicePromptInput> = {}): IAdvicePromptInput {
  return {
    profile: minimalistProfile(),
    candidate: makeCandidate('Camisa beige', 'TOP'),
    measurement: makeMeasurement(),
    pairedGarments: [],
    bestOutfit: null,
    duplicateNames: [],
    openGaps: [],
    hasPhoto: false,
    ...overrides,
  };
}

describe('adviceInstructions', () => {
  it('prohíbe repetir el veredicto, que es lo que hacía que no aportara nada', () => {
    expect(adviceInstructions).toContain('No repitas el veredicto ni lo parafrasees');
  });

  it('sigue prohibiendo contradecirlo', () => {
    expect(adviceInstructions).toContain('Tampoco lo contradigas ni lo suavices');
  });

  it('acota la alternativa a la lista y prohíbe inventarse una compra', () => {
    expect(adviceInstructions).toContain('SU LISTA DE LA COMPRA');
    expect(adviceInstructions).toContain('Nunca propongas algo que no esté ahí');
  });

  it('exige nombrar las prendas y deja los ids fuera del texto', () => {
    expect(adviceInstructions).toContain('cada prenda va por su nombre y nunca por su id');
  });

  it('prohíbe recitar los números que ya están en pantalla', () => {
    expect(adviceInstructions).toContain('No recites los números');
  });

  it('distingue los tres veredictos: "Opcional" no es un no', () => {
    expect(adviceInstructions).toContain('"Te la recomiendo":');
    expect(adviceInstructions).toContain('"Opcional":');
    expect(adviceInstructions).toContain('"No te la recomiendo":');
  });

  it('no deja describir a la persona de la foto', () => {
    expect(adviceInstructions).toContain('nunca a la persona que pueda aparecer en ella');
  });
});

describe('buildAdvicePrompt', () => {
  it('cita cada brecha por su id corto, con su puesto y lo que desbloquea', () => {
    const prompt = buildAdvicePrompt(makeInput({ openGaps: [coatGap] }));

    expect(prompt).toContain('SU LISTA DE LA COMPRA');
    expect(prompt).toContain('b1 · abrigo de lana gris');
    expect(prompt).toContain('puesto 1 de su lista');
    expect(prompt).toContain('desbloquearía 4 conjunto(s)');
  });

  it('omite el bloque de la lista si no hay brechas, en vez de dejarlo vacío', () => {
    const prompt = buildAdvicePrompt(makeInput());

    expect(prompt).not.toContain('SU LISTA DE LA COMPRA');
  });

  it('le dice al modelo que el veredicto ya está en pantalla', () => {
    const prompt = buildAdvicePrompt(makeInput());

    expect(prompt).toContain('VEREDICTO YA DECIDIDO (lo tiene delante, no lo repitas)');
  });

  it('no menciona ninguna foto cuando la prenda no tiene portada', () => {
    const prompt = buildAdvicePrompt(makeInput({ hasPhoto: false }));

    expect(prompt).not.toContain('La foto adjunta');
  });

  it('ata la foto a la prenda cuando sí viaja', () => {
    const prompt = buildAdvicePrompt(makeInput({ hasPhoto: true }));

    expect(prompt).toContain('La foto adjunta es esta prenda');
  });

  it('sólo cita los números que midió el motor', () => {
    const prompt = buildAdvicePrompt(makeInput());

    expect(prompt).toContain('Entra en 2 conjunto(s)');
    expect(prompt).toContain('Sube 1 punto(s)');
  });

  it('cuenta con palabras lo que vale cero, para que nadie lo recite', () => {
    const prompt = buildAdvicePrompt(makeInput());

    expect(prompt).toContain('Ninguno es imposible sin ella');
    expect(prompt).not.toMatch(/\b0 (son|punto)/);
  });

  it('no dice que una capa no abre nada cuando sí crea conjuntos nuevos', () => {
    const measurement = makeMeasurement();
    if (measurement.impact) {
      measurement.impact.newLayerOutfitsEstimate = 62;
      measurement.impact.matchingLayerOutfitsEstimate = 28;
    }

    const prompt = buildAdvicePrompt(makeInput({ measurement }));

    expect(prompt).toContain('Es una capa: abre 62 conjunto(s) nuevos');
    expect(prompt).toContain('en 28 queda igual o mejor');
    expect(prompt).not.toContain('Ninguno es imposible sin ella');
  });

  it('enseña el mejor conjunto del motor con los ids de la lista', () => {
    const prompt = buildAdvicePrompt(
      makeInput({
        pairedGarments: [jean],
        bestOutfit: { shortIds: ['g1'], score: 93, scenarioLabel: 'Minimalista a 13 °C' },
      }),
    );

    expect(prompt).toContain('g1 · Jean azul (Jean, parte de abajo, Azul, liso, casual)');
    expect(prompt).toContain('la prenda que está mirando + g1 · 93 de 100 · Minimalista a 13 °C');
  });

  it('omite el mejor conjunto cuando no entra en ninguno', () => {
    expect(buildAdvicePrompt(makeInput())).not.toContain('MEJOR CONJUNTO CON ELLA');
  });
});
