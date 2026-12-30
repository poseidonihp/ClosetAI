import { describe, expect, it } from 'vitest';
import { FitPreferenceEnum, GarmentMaterialEnum, GarmentPatternEnum } from '@closetai/shared-types';
import { buildVisionPrompt, visionInstructions } from './vision.prompt.v5';
import type { IVisionCatalogEntry } from './vision.types';

const tshirt: IVisionCatalogEntry = {
  slug: 'camiseta',
  name: 'Camiseta',
  slot: 'TOP',
  defaultFormality: 1,
  defaultWeatherMinC: 16,
  defaultWeatherMaxC: 40,
};

const belt: IVisionCatalogEntry = {
  slug: 'cinturon',
  name: 'Cinturón',
  slot: 'ACCESSORY',
  defaultFormality: 3,
  defaultWeatherMinC: null,
  defaultWeatherMaxC: null,
};

describe('visionInstructions', () => {
  it.each([
    ['estampado', GarmentPatternEnum.options],
    ['material', GarmentMaterialEnum.options],
    ['corte', FitPreferenceEnum.options],
  ])('explica cada valor de %s, para que el modelo no adivine su significado', (_, values) => {
    for (const value of values) {
      expect(visionInstructions).toContain(`   - ${value}: `);
    }
  });

  it('aclara que un acolchado o una textura no son estampado', () => {
    expect(visionInstructions).toContain('Costuras, acolchado, textura');
    expect(visionInstructions).toContain('Si no puedes nombrar el dibujo y sus colores, es SOLID.');
  });

  it('prohíbe describir a la persona de la foto', () => {
    expect(visionInstructions).toContain('ni edad, ni género, ni complexión, ni tono de piel');
  });

  it('da un nombre para la negativa, porque uno vacío no pasa la validación', () => {
    expect(visionInstructions).toContain('"Prenda no identificable" en `suggestedName`');
  });
});

describe('buildVisionPrompt', () => {
  it('manda la formalidad y el rango térmico del catálogo como punto de partida', () => {
    const prompt = buildVisionPrompt([tshirt], 1);

    expect(prompt).toContain('- camiseta — Camiseta — TOP — 1 — 16 a 40 °C');
  });

  it('no inventa un rango para los tipos que no lo tienen', () => {
    const prompt = buildVisionPrompt([belt], 1);

    expect(prompt).toContain('- cinturon — Cinturón — ACCESSORY — 3 — sin rango');
    expect(prompt).not.toContain('null');
  });

  it('dice cuántas fotos van sólo cuando hay más de una', () => {
    expect(buildVisionPrompt([tshirt], 1)).toContain('Analiza la foto adjunta');
    expect(buildVisionPrompt([tshirt], 3)).toContain('Van 3 fotos de la misma prenda');
  });
});
