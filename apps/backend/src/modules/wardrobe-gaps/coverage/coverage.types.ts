import type {
  CoverageScenario,
  Garment,
  GarmentSlot,
  GarmentType,
  GapHypothesis,
  StyleArchetype,
  StyleProfile,
  WardrobeCoverage,
} from '@closetai/shared-types';
import type { IScoredOutfit } from '../../stylist/engine/engine.types';

/**
 * Tipos del análisis de cobertura. Como el motor, este módulo es **código puro**
 * sobre los DTO de `shared-types`: no conoce Prisma ni Nest, así que un caso
 * golden se escribe con objetos literales.
 */

/** Un tipo de prenda descartado: no se vuelve a proponer en ningún color. */
export interface IDismissedGap {
  garmentTypeId: string;
}

export interface ICoverageInput {
  garments: readonly Garment[];
  profile: StyleProfile;
  catalog: readonly GarmentType[];
  dismissed: readonly IDismissedGap[];
  now: Date;
}

/** Un escenario antes de evaluarlo: sólo lo que lo define. */
export interface IScenarioSpec {
  id: string;
  styleTag: StyleArchetype;
  temperatureC: number;
  label: string;
}

/** Lo que el motor produjo para un escenario. */
export interface IScenarioRun {
  spec: IScenarioSpec;
  scenario: CoverageScenario;
  eligible: readonly Garment[];
  scored: readonly IScoredOutfit[];
  coreKeys: ReadonlySet<string>;
}

/** De dónde sale una carencia. Sólo `VARIETY` es una mejora; el resto es necesidad. */
export type NeedKind = 'MISSING_SLOT' | 'LAYER' | 'FORMALITY' | 'VARIETY';

/** Una carencia de la matriz, antes de traducirla a prendas concretas. */
export interface INeed {
  kind: NeedKind;
  slot: GarmentSlot;
  targetFormality: number;
  minFormality: number;
  maxFormality: number;
  scenarioIds: string[];
  temperatureC: number;
  /** En `FORMALITY`, true si los conjuntos se pasan de formales en vez de quedarse cortos. */
  isTooFormal: boolean;
}

export interface ICoverageResult {
  coverage: WardrobeCoverage;
  hypotheses: GapHypothesis[];
  note: string | null;
}
