import { describe, expect, it } from 'vitest';
import type { Garment } from '@closetai/shared-types';
import { basicCloset } from '../../stylist/engine/engine.fixtures';
import { analyzeCoverage } from '../coverage/coverage';
import { coveredCloset, makeCoverageInput, minimalistProfile } from '../coverage/coverage.fixtures';
import { buildGapsPrompt, gapsInstructions } from './gaps.prompt.v2';

/**
 * El prompt de los vacíos: lo que no puede perderse al reescribirlo.
 */

/**
 * Prompt construido con un análisis real.
 * @param {Parameters<typeof minimalistProfile>[0]} [overrides] - Campos del perfil.
 * @param {readonly Garment[]} [closet] - Clóset del caso; por defecto, el básico.
 * @returns {string}
 */
function promptFor(
  overrides: Parameters<typeof minimalistProfile>[0] = {},
  closet: readonly Garment[] = basicCloset(),
): string {
  const profile = minimalistProfile(overrides);
  const { coverage, hypotheses } = analyzeCoverage(makeCoverageInput(closet, { profile }));
  return buildGapsPrompt({ profile, coverage, hypotheses });
}

describe('gapsInstructions', () => {
  it('no deja inventar el corte: v1 proponía mocasines de «corte ajustado»', () => {
    expect(gapsInstructions).toContain('Sin corte, tela ni ningún detalle');
  });

  it('prohíbe recitar los números que ya están en la tarjeta', () => {
    expect(gapsInstructions).toContain('No recites números');
  });

  it('pide decir con qué prendas del usuario se lleva', () => {
    expect(gapsInstructions).toContain('nombrando las prendas de SE LLEVA CON');
  });

  it('no deja vender una mejora como si fuera una necesidad', () => {
    expect(gapsInstructions).toContain('No digas que la necesita');
  });

  it('deja fuera del texto los ids y la trastienda', () => {
    expect(gapsInstructions).toContain('Los ids van sólo en `hypothesisId`');
    expect(gapsInstructions).toContain('No cuentes cómo trabajas');
  });
});

describe('buildGapsPrompt', () => {
  it('separa las mejoras de lo que falta y omite el grupo vacío', () => {
    const covered = promptFor({}, coveredCloset());

    expect(covered).toContain('TE DARÍA MÁS OPCIONES (ya puede vestirse sin esto):');
    expect(covered).not.toContain('TE FALTA (sin esto');
    // El clóset básico no tiene ninguna capa para el escenario fresco.
    expect(promptFor()).toContain('TE FALTA (sin esto no puede vestirse para algo):');
  });

  it('dice qué tipos tiene hoy en cada parte del cuerpo', () => {
    expect(promptFor()).toMatch(/- Calzado: \S+.* · (casual|muy casual|de )/);
    expect(promptFor()).toContain('- Accesorio: ninguna prenda disponible.');
  });

  it('no manda los conteos ni las notas del motor: así no los puede recitar', () => {
    expect(promptFor()).not.toMatch(/conjunto\(s\)|\/100|puntos/);
  });

  it('no menciona lo que el usuario no declaró', () => {
    expect(promptFor()).not.toContain('Presupuesto');
    expect(promptFor({ budgetTier: 'MID' })).toContain('Presupuesto');
  });
});
