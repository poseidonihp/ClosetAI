import type { Garment, GarmentSlot } from '@closetai/shared-types';
import { formalityWindowByStyleTag } from '../../stylist/engine/engine.constants';
import { defaultScenarioTemperatureC } from './coverage.constants';
import type { INeed, IScenarioRun } from './coverage.types';

/** Partes del cuerpo en las que se busca una franja de formalidad vacía. */
const varietySlots: readonly GarmentSlot[] = [
  'FOOTWEAR',
  'MID_LAYER',
  'OUTERWEAR',
  'TOP',
  'BOTTOM',
];

/**
 * Franjas de formalidad que piden los estilos y que una parte del cuerpo no tiene.
 * @remarks La media de un conjunto las esconde: una camisa formal compensa unos tenis.
 * @remarks La otra banda térmica va al final: cuenta si el clima declarado no dio nada.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {INeed[]}
 */
export function varietyNeeds(runs: readonly IScenarioRun[]): INeed[] {
  const eligible = [...new Set(runs.flatMap(run => [...run.eligible]))];
  const levelNeeds = varietySlots.flatMap(slot =>
    requestedLevels(runs)
      .filter(level => !hasLevel(eligible, slot, level))
      .map(level => toVarietyNeed(slot, { target: level, min: level, max: level }, runs)),
  );
  const otherTemperatures = [...new Set(runs.map(run => run.spec.temperatureC))].slice(1);
  return [
    ...levelNeeds,
    ...accessoryNeeds(eligible, runs),
    ...otherTemperatures.flatMap(temperatureC =>
      levelNeeds.map(need => ({ ...need, temperatureC })),
    ),
  ];
}

/**
 * Niveles de formalidad que pide al menos uno de los estilos evaluados.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {number[]}
 */
function requestedLevels(runs: readonly IScenarioRun[]): number[] {
  const levels = new Set<number>();
  for (const run of runs) {
    const window = formalityWindowByStyleTag[run.spec.styleTag];
    for (let level: number = window.min; level <= window.max; level += 1) {
      levels.add(level);
    }
  }
  return [...levels].sort((first, second) => first - second);
}

/**
 * Indica si hay alguna prenda de esa parte del cuerpo con esa formalidad.
 * @param {readonly Garment[]} eligible - Prendas que el motor puede usar.
 * @param {GarmentSlot} slot - Parte del cuerpo.
 * @param {number} level - Nivel de formalidad buscado.
 * @returns {boolean}
 */
function hasLevel(eligible: readonly Garment[], slot: GarmentSlot, level: number): boolean {
  return eligible.some(garment => garment.slot === slot && garment.formality === level);
}

/**
 * Pide un accesorio cuando no hay ninguno, sin exigir un nivel concreto.
 * @param {readonly Garment[]} eligible - Prendas que el motor puede usar.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {INeed[]}
 */
function accessoryNeeds(eligible: readonly Garment[], runs: readonly IScenarioRun[]): INeed[] {
  if (eligible.some(garment => garment.slot === 'ACCESSORY')) {
    return [];
  }
  const levels = requestedLevels(runs);
  if (levels.length === 0) {
    return [];
  }
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  return [toVarietyNeed('ACCESSORY', { min, max, target: Math.floor((min + max) / 2) }, runs)];
}

/**
 * Construye la carencia con los escenarios que piden esa formalidad.
 * @param {GarmentSlot} slot - Parte del cuerpo.
 * @param {{ target: number; min: number; max: number }} range - Formalidad preferida y admitida.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {INeed}
 */
function toVarietyNeed(
  slot: GarmentSlot,
  range: { target: number; min: number; max: number },
  runs: readonly IScenarioRun[],
): INeed {
  return {
    slot,
    kind: 'VARIETY',
    targetFormality: range.target,
    minFormality: range.min,
    maxFormality: range.max,
    scenarioIds: runs.filter(run => asksFor(run, range.min, range.max)).map(run => run.spec.id),
    temperatureC: runs[0]?.spec.temperatureC ?? defaultScenarioTemperatureC,
    isTooFormal: false,
  };
}

/**
 * Indica si el estilo del escenario admite alguna formalidad de la franja.
 * @param {IScenarioRun} run - Escenario evaluado.
 * @param {number} min - Formalidad mínima de la franja.
 * @param {number} max - Formalidad máxima de la franja.
 * @returns {boolean}
 */
function asksFor(run: IScenarioRun, min: number, max: number): boolean {
  const window = formalityWindowByStyleTag[run.spec.styleTag];
  return min <= window.max && max >= window.min;
}
