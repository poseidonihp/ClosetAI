import {
  colorFamilyFromHex,
  enumLabels,
  formalityLabel,
  type CoverageSlot,
  type Garment,
  type GarmentSlot,
  type GarmentType,
  type GapHypothesis,
} from '@closetai/shared-types';
import { harmonyScore } from '../../stylist/engine/color-harmony';
import {
  formalityGapWorthMentioning,
  formalityWindowByStyleTag,
  weatherToleranceC,
} from '../../stylist/engine/engine.constants';
import { matchesAvoidedColor } from '../../stylist/engine/garment-rules';
import { preferSuitedTypes } from './audience';
import {
  accessoryPriorityFactor,
  colorRankPenalty,
  hypothesisShortIdPrefix,
  hypotheticalGarmentIdDigits,
  hypotheticalGarmentIdPrefix,
  leatherColors,
  maxHypotheses,
  maxTypesByNeed,
  minScoreGainPoints,
  priorityWeights,
  repeatedColorPenalty,
  requiredPriorityBonus,
  upgradeScoreGainBonus,
  versatileColors,
} from './coverage.constants';
import type { ICoverageInput, INeed, IScenarioRun, NeedKind } from './coverage.types';
import { measureGarmentImpact, type IGarmentImpact, type IWornOutfit } from './measure';
import { pickOutfit, rankVaried } from './rank-gaps';
import { varietyNeeds } from './variety-needs';

/**
 * Qué prendas merece la pena probar a añadir, y qué desbloquearía cada una.
 *
 * El cálculo es el mismo que produce los looks: se mete la prenda hipotética en
 * el clóset, se vuelve a pasar el motor por todos los escenarios y se cuenta la
 * diferencia. Nada de esto se le pregunta al modelo.
 */

/** Slots del núcleo que una compra puede arreglar. */
const coreNeedSlots: readonly GarmentSlot[] = ['TOP', 'BOTTOM', 'FOOTWEAR'];
/** Carencias que se proponen siempre: sin esa prenda no te puedes vestir. */
const requiredNeeds: ReadonlySet<NeedKind> = new Set(['MISSING_SLOT', 'LAYER']);
/** Partes del cuerpo cuyo color se elige entre los del cuero. */
const leatherSlots: ReadonlySet<GarmentSlot> = new Set(['FOOTWEAR', 'ACCESSORY']);

/** Una prenda hipotética antes de evaluarla. */
interface IHypothesisDraft {
  type: GarmentType;
  colorHex: string;
  colorName: string;
  need: INeed;
}

export interface IHypothesisContext {
  input: ICoverageInput;
  runs: readonly IScenarioRun[];
  slots: readonly CoverageSlot[];
}

/**
 * Propone y evalúa las prendas hipotéticas que podrían cerrar las brechas.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios ya evaluados.
 * @returns {GapHypothesis[]}
 */
export function buildHypotheses(context: IHypothesisContext): GapHypothesis[] {
  const drafts: IHypothesisDraft[] = [];
  for (const need of collectNeeds(context.runs)) {
    drafts.push(...toDrafts(need, context, drafts));
  }

  const outfitsById = new Map<string, readonly IWornOutfit[]>();
  const worthBuying = drafts.slice(0, maxHypotheses).flatMap((draft, index) => {
    const measured = measureGarmentImpact(context, toHypotheticalGarment(draft, index));
    const hypothesis = toHypothesis(draft, index, measured, context);
    outfitsById.set(hypothesis.id, outfitsForNeed(measured.competitiveOutfits, draft.need));
    return isWorthBuying(hypothesis, draft.need) ? [hypothesis] : [];
  });

  return withVariedOutfits(rankVaried(worthBuying), outfitsById, context).map(
    (hypothesis, index) => ({ ...hypothesis, id: toHypothesisShortId(index) }),
  );
}

/**
 * Conjuntos de los escenarios que motivaron la carencia; si no hay, todos.
 * @param {readonly IWornOutfit[]} outfits - Conjuntos que llevan la candidata.
 * @param {INeed} need - Carencia que la propuso.
 * @returns {readonly IWornOutfit[]}
 */
function outfitsForNeed(outfits: readonly IWornOutfit[], need: INeed): readonly IWornOutfit[] {
  const relevant = outfits.filter(outfit => need.scenarioIds.includes(outfit.scenarioId));
  return relevant.length > 0 ? relevant : outfits;
}

/**
 * Enseña cada candidata con un buen conjunto: que contraste y no repita prendas.
 * @remarks El mejor a secas era el mismo para casi todas, y también su texto.
 * @param {readonly GapHypothesis[]} hypotheses - Candidatas ya ordenadas.
 * @param {ReadonlyMap<string, readonly IWornOutfit[]>} outfitsById - Conjuntos por candidata.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {GapHypothesis[]}
 */
function withVariedOutfits(
  hypotheses: readonly GapHypothesis[],
  outfitsById: ReadonlyMap<string, readonly IWornOutfit[]>,
  context: IHypothesisContext,
): GapHypothesis[] {
  const shown = new Map<string, number>();
  const families = new Map(
    context.input.garments.map(({ id, primaryColorHex }) => [
      id,
      colorFamilyFromHex(primaryColorHex),
    ]),
  );
  return hypotheses.map(hypothesis => {
    const ownFamily = colorFamilyFromHex(hypothesis.colorHex);
    const outfit = pickOutfit(
      outfitsById.get(hypothesis.id) ?? [],
      garmentId => (shown.get(garmentId) ?? 0) + (families.get(garmentId) === ownFamily ? 1 : 0),
    );
    if (outfit === null) {
      return hypothesis;
    }
    outfit.companionIds.forEach(id => shown.set(id, (shown.get(id) ?? 0) + 1));
    return {
      ...hypothesis,
      wornWith: namesOf(outfit.companionIds, context),
      wornForLabel: labelsOf([outfit.scenarioId], context)[0] ?? null,
    };
  });
}

/**
 * Id corto de la prenda candidata que ocupa una posición. Los ids son
 * posicionales y sólo significan algo dentro del análisis que los emitió.
 * @param {number} index - Posición, empezando en 0.
 * @returns {string}
 */
export function toHypothesisShortId(index: number): string {
  return `${hypothesisShortIdPrefix}${index + 1}`;
}

/**
 * Lo que impide vestirse para algún escenario, se pueda proponer una prenda o no.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {INeed[]}
 */
export function essentialNeeds(runs: readonly IScenarioRun[]): INeed[] {
  return mergeNeeds(
    runs.flatMap(run => [...missingSlotNeeds(run), ...layerNeeds(run), ...formalityNeeds(run)]),
  );
}

/**
 * Recorre los escenarios y anota qué le falta a cada uno.
 * @param {readonly IScenarioRun[]} runs - Escenarios ya evaluados.
 * @returns {INeed[]}
 */
function collectNeeds(runs: readonly IScenarioRun[]): INeed[] {
  return [...essentialNeeds(runs), ...varietyNeeds(runs)];
}

/**
 * Construye una carencia a partir del escenario que la detectó.
 * @param {NeedKind} kind - De dónde sale la carencia.
 * @param {GarmentSlot} slot - Slot que falta.
 * @param {{ min: number; max: number }} range - Franja de formalidad que la resuelve.
 * @param {IScenarioRun} run - Escenario que la detectó.
 * @returns {INeed}
 */
function toNeed(
  kind: NeedKind,
  slot: GarmentSlot,
  range: { min: number; max: number },
  run: IScenarioRun,
): INeed {
  return {
    kind,
    slot,
    targetFormality: Math.round((range.min + range.max) / 2),
    minFormality: range.min,
    maxFormality: range.max,
    scenarioIds: [run.spec.id],
    temperatureC: run.spec.temperatureC,
    isTooFormal: false,
  };
}

/**
 * Slots obligatorios sin ninguna prenda disponible: sin ellos no hay look.
 * @param {IScenarioRun} run - Escenario evaluado.
 * @returns {INeed[]}
 */
function missingSlotNeeds(run: IScenarioRun): INeed[] {
  const window = formalityWindowByStyleTag[run.spec.styleTag];
  return run.scenario.missingSlots.map(slot => toNeed('MISSING_SLOT', slot, window, run));
}

/**
 * Falta de abrigo cuando la temperatura sí lo pide y ya hay base que abrigar.
 * @param {IScenarioRun} run - Escenario evaluado.
 * @returns {INeed[]}
 */
function layerNeeds(run: IScenarioRun): INeed[] {
  const hasBase = run.scenario.missingSlots.length === 0;
  if (!hasBase || !run.scenario.needsLayer || run.scenario.hasLayer) {
    return [];
  }
  return [toNeed('LAYER', 'OUTERWEAR', formalityWindowByStyleTag[run.spec.styleTag], run)];
}

/**
 * El clóset arma conjuntos pero ninguno alcanza la ventana de formalidad del
 * estilo. Se acusa al slot cuyas prendas se quedan **todas** del lado corto: es
 * el que se puede arreglar comprando, y decirlo así nombra la prenda exacta.
 * @param {IScenarioRun} run - Escenario evaluado.
 * @returns {INeed[]}
 */
function formalityNeeds(run: IScenarioRun): INeed[] {
  const [best] = run.scored;
  if (!best || best.formalityGap < formalityGapWorthMentioning) {
    return [];
  }
  const window = formalityWindowByStyleTag[run.spec.styleTag];
  const isBelow = best.averageFormality < window.min;
  const target = isBelow ? window.min : window.max;

  return coreNeedSlots
    .filter(slot => alwaysOffTarget(run.eligible, slot, target, isBelow))
    .map(slot => ({ ...toNeed('FORMALITY', slot, window, run), isTooFormal: !isBelow }));
}

/**
 * Indica si todas las prendas disponibles de un slot se quedan del mismo lado de
 * la formalidad objetivo. Un slot vacío no cuenta: de ése ya se encarga
 * `missingSlotNeeds`.
 * @param {readonly Garment[]} eligible - Prendas que pasaron las reglas duras.
 * @param {GarmentSlot} slot - Slot a revisar.
 * @param {number} target - Formalidad objetivo.
 * @param {boolean} isBelow - True si al conjunto le falta formalidad.
 * @returns {boolean}
 */
function alwaysOffTarget(
  eligible: readonly Garment[],
  slot: GarmentSlot,
  target: number,
  isBelow: boolean,
): boolean {
  const inSlot = eligible.filter(garment => garment.slot === slot);
  if (inSlot.length === 0) {
    return false;
  }
  return isBelow
    ? inSlot.every(garment => garment.formality < target)
    : inSlot.every(garment => garment.formality > target);
}

/**
 * Une las carencias que piden lo mismo, quedándose con la temperatura más
 * exigente y con todos los escenarios que las reclamaron.
 * @param {readonly INeed[]} needs - Carencias sueltas, una por escenario.
 * @returns {INeed[]}
 */
function mergeNeeds(needs: readonly INeed[]): INeed[] {
  const merged = new Map<string, INeed>();
  for (const need of needs) {
    const key = `${need.kind}:${need.slot}:${need.minFormality}:${need.maxFormality}:${need.isTooFormal}`;
    const current = merged.get(key);
    if (!current) {
      merged.set(key, { ...need, scenarioIds: [...need.scenarioIds] });
    } else {
      current.scenarioIds.push(...need.scenarioIds);
      current.temperatureC = Math.min(current.temperatureC, need.temperatureC);
    }
  }
  return [...merged.values()].sort(
    (first, second) => second.scenarioIds.length - first.scenarioIds.length,
  );
}

/**
 * Traduce una carencia a prendas concretas del catálogo, con su color.
 * @param {INeed} need - Carencia detectada.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @param {readonly IHypothesisDraft[]} chosen - Prendas ya propuestas por otras carencias.
 * @returns {IHypothesisDraft[]}
 */
function toDrafts(
  need: INeed,
  context: IHypothesisContext,
  chosen: readonly IHypothesisDraft[],
): IHypothesisDraft[] {
  const fresh: IHypothesisDraft[] = [];
  for (const type of pickTypes(need, context)) {
    const proposed = [...chosen, ...fresh];
    const color = pickColor(type.slot, context, proposed);
    const isNew = !proposed.some(draft => isSameIdea(draft.type, type));
    if (fresh.length < maxTypesByNeed[need.kind] && isNew && color !== null) {
      const draft = { type, need, ...color };
      fresh.push(...(isDismissed(draft, context) ? [] : [draft]));
    }
  }
  return fresh;
}

/**
 * Indica si dos tipos resuelven lo mismo: misma parte del cuerpo y formalidad.
 * @param {GarmentType} first - Primer tipo.
 * @param {GarmentType} second - Segundo tipo.
 * @returns {boolean}
 */
function isSameIdea(first: GarmentType, second: GarmentType): boolean {
  return first.slot === second.slot && first.defaultFormality === second.defaultFormality;
}

/**
 * Tipos del catálogo que encajan con la carencia, del más al menos adecuado.
 * @remarks Se prefiere lo que no tiene: una categoría nueva abre más que un duplicado.
 * @param {INeed} need - Carencia detectada.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {GarmentType[]}
 */
function pickTypes(need: INeed, context: IHypothesisContext): GarmentType[] {
  const avoided = new Set(context.input.profile.avoidedGarmentTypeIds);
  const owned = new Set(context.input.garments.map(garment => garment.garmentTypeId));

  const candidates = context.input.catalog
    .filter(type => type.slot === need.slot && !avoided.has(type.id))
    .filter(type => fitsTemperature(type, need.temperatureC));
  const withinRange = candidates.filter(
    type =>
      type.defaultFormality >= need.minFormality && type.defaultFormality <= need.maxFormality,
  );
  const pool = withinRange.length > 0 || need.kind === 'VARIETY' ? withinRange : candidates;

  return preferSuitedTypes(pool, context.input.profile).sort((first, second) =>
    compareTypes(first, second, need.targetFormality, owned),
  );
}

/**
 * Ordena los tipos por cercanía a la formalidad objetivo, luego por novedad y
 * finalmente por el orden del catálogo, que es estable.
 * @param {GarmentType} first - Primer tipo.
 * @param {GarmentType} second - Segundo tipo.
 * @param {number} targetFormality - Formalidad objetivo.
 * @param {ReadonlySet<string>} owned - Tipos que el usuario ya tiene.
 * @returns {number}
 */
function compareTypes(
  first: GarmentType,
  second: GarmentType,
  targetFormality: number,
  owned: ReadonlySet<string>,
): number {
  const distance =
    Math.abs(first.defaultFormality - targetFormality) -
    Math.abs(second.defaultFormality - targetFormality);
  if (distance !== 0) {
    return distance;
  }
  const novelty = Number(owned.has(first.id)) - Number(owned.has(second.id));
  return novelty !== 0 ? novelty : first.sortOrder - second.sortOrder;
}

/**
 * Indica si el rango térmico por defecto del tipo admite esa temperatura, con el
 * mismo margen que aplica el motor a una prenda real.
 * @param {GarmentType} type - Tipo del catálogo.
 * @param {number} temperatureC - Temperatura del escenario.
 * @returns {boolean}
 */
function fitsTemperature(type: GarmentType, temperatureC: number): boolean {
  const { defaultWeatherMinC, defaultWeatherMaxC } = type;
  const warmEnough =
    defaultWeatherMinC === null || temperatureC >= defaultWeatherMinC - weatherToleranceC;
  const coolEnough =
    defaultWeatherMaxC === null || temperatureC <= defaultWeatherMaxC + weatherToleranceC;
  return warmEnough && coolEnough;
}

/**
 * Colores de una lista que el usuario no ha marcado como evitados.
 * @param {readonly string[]} avoidedColors - Colores que el usuario evita.
 * @param {typeof versatileColors} [colors=versatileColors] - Colores entre los que elegir.
 * @returns {typeof versatileColors}
 */
export function allowedColors(
  avoidedColors: readonly string[],
  colors: typeof versatileColors = versatileColors,
): typeof versatileColors {
  return colors.filter(color => !matchesAvoidedColor(color.name, color.hex, avoidedColors));
}

/**
 * Colores posibles para una parte del cuerpo, sin los que el usuario evita.
 * @remarks Si evita todos los del cuero valen los versátiles: sin color no hay sugerencia.
 * @param {GarmentSlot} slot - Slot de la prenda hipotética.
 * @param {readonly string[]} avoidedColors - Colores que el usuario evita.
 * @returns {typeof versatileColors}
 */
function colorsFor(slot: GarmentSlot, avoidedColors: readonly string[]): typeof versatileColors {
  const leather = leatherSlots.has(slot) ? allowedColors(avoidedColors, leatherColors) : [];
  return leather.length > 0 ? leather : allowedColors(avoidedColors);
}

/**
 * Elige el color que mejor armoniza con el resto y que menos se repite.
 * @remarks Los neutros empatan en armonía: sin la repetición todo salía negro.
 * @param {GarmentSlot} slot - Slot de la prenda hipotética.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @param {readonly IHypothesisDraft[]} proposed - Prendas ya propuestas.
 * @returns {{ colorHex: string; colorName: string } | null}
 */
function pickColor(
  slot: GarmentSlot,
  context: IHypothesisContext,
  proposed: readonly IHypothesisDraft[],
): { colorHex: string; colorName: string } | null {
  const { garments, profile } = context.input;
  const palette = garments
    .filter(garment => garment.slot !== slot)
    .map(garment => garment.primaryColorHex);
  const taken = [
    ...garments.filter(garment => garment.slot === slot).map(garment => garment.primaryColorHex),
    ...proposed.map(draft => draft.colorHex),
  ].map(colorFamilyFromHex);

  let best: { hex: string; name: string } | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const [rank, candidate] of colorsFor(slot, profile.avoidedColors).entries()) {
    const family = colorFamilyFromHex(candidate.hex);
    const repeats = taken.filter(takenFamily => takenFamily === family).length;
    const penalty = repeats * repeatedColorPenalty + rank * colorRankPenalty;
    const score = harmonyScore([...palette, candidate.hex]).score - penalty;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best === null ? null : { colorHex: best.hex, colorName: best.name };
}

/**
 * Indica si el usuario ya descartó este tipo de prenda, en cualquier color.
 * @remarks El color depende de las demás propuestas y cambia de un análisis a otro.
 * @param {IHypothesisDraft} draft - Prenda hipotética.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {boolean}
 */
function isDismissed(draft: IHypothesisDraft, context: IHypothesisContext): boolean {
  return context.input.dismissed.some(gap => gap.garmentTypeId === draft.type.id);
}

/**
 * Reúne lo que se sabe de una prenda hipotética ya medida.
 * @param {IHypothesisDraft} draft - Prenda hipotética.
 * @param {number} index - Posición, para el id corto provisional.
 * @param {IGarmentImpact} measured - Lo que midió el motor al añadirla.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {GapHypothesis}
 */
function toHypothesis(
  draft: IHypothesisDraft,
  index: number,
  measured: IGarmentImpact,
  context: IHypothesisContext,
): GapHypothesis {
  return {
    wornWith: [],
    wornForLabel: null,
    scoreGain: measured.scoreGain,
    newlyCoveredScenarioIds: measured.newlyCoveredScenarioIds,
    unlockedOutfitsEstimate: measured.unlockedOutfitsEstimate,
    id: toHypothesisShortId(index),
    garmentTypeId: draft.type.id,
    garmentTypeSlug: draft.type.slug,
    garmentTypeName: draft.type.name,
    slot: draft.type.slot,
    colorHex: draft.colorHex,
    colorName: draft.colorName,
    formality: draft.type.defaultFormality,
    necessity: draft.need.kind === 'VARIETY' ? 'UPGRADE' : 'ESSENTIAL',
    priorityScore: toPriorityScore(measured, draft.need),
    rationale: describe(draft, context),
  };
}

/**
 * Prioridad dentro de su grupo: necesidades y mejoras se ordenan por separado.
 * @remarks Una mejora vale por los conjuntos que quedan a la altura de los de hoy.
 * @param {IGarmentImpact} measured - Medidas del motor.
 * @param {INeed} need - Carencia que la propuso.
 * @returns {number}
 */
function toPriorityScore(measured: IGarmentImpact, need: INeed): number {
  if (need.kind === 'VARIETY') {
    const slotFactor = need.slot === 'ACCESSORY' ? accessoryPriorityFactor : 1;
    const gainFactor = 1 + measured.scoreGain * upgradeScoreGainBonus;
    return measured.competitiveOutfits.length * gainFactor * slotFactor;
  }
  return (
    measured.newlyCoveredScenarioIds.length * priorityWeights.newlyCoveredScenario +
    measured.unlockedOutfitsEstimate * priorityWeights.unlockedOutfit +
    measured.scoreGain * priorityWeights.scoreGainPoint +
    (requiredNeeds.has(need.kind) ? requiredPriorityBonus : 0)
  );
}

/**
 * Indica si la prenda aporta lo bastante como para proponer una compra.
 * @remarks Lo obligatorio pasa siempre: medido por separado puede dar cero.
 * @param {GapHypothesis} hypothesis - Prenda hipotética ya evaluada.
 * @param {INeed} need - Carencia que la propuso.
 * @returns {boolean}
 */
function isWorthBuying(hypothesis: GapHypothesis, need: INeed): boolean {
  if (requiredNeeds.has(need.kind)) {
    return true;
  }
  if (need.kind === 'VARIETY') {
    return hypothesis.priorityScore > 0;
  }
  return (
    hypothesis.unlockedOutfitsEstimate > 0 ||
    hypothesis.newlyCoveredScenarioIds.length > 0 ||
    hypothesis.scoreGain >= minScoreGainPoints
  );
}

/**
 * Redacta qué hueco llena la prenda. Sin números: ésos ya van en la tarjeta.
 * @param {IHypothesisDraft} draft - Prenda hipotética.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {string}
 */
function describe(draft: IHypothesisDraft, context: IHypothesisContext): string {
  const { need, type } = draft;
  const slotLabel = enumLabels.garmentSlot[type.slot].toLowerCase();
  const formality = formalityLabel(type.defaultFormality).toLowerCase();
  const formalityProblem = need.isTooFormal
    ? 'Los conjuntos de hoy resultan demasiado formales para'
    : 'Ningún conjunto de hoy llega a la formalidad de';
  const descriptions = {
    MISSING_SLOT: describeMissingSlot(need, context),
    LAYER: `A ${need.temperatureC} °C hace falta una capa y no tiene ninguna disponible.`,
    FORMALITY: `${formalityProblem} estos estilos: ${stylesOf(need, context)}.`,
    VARIETY:
      type.slot === 'ACCESSORY'
        ? 'No tiene ningún accesorio.'
        : `No tiene nada ${formality} en ${slotLabel}, y sus estilos lo piden.`,
  } satisfies Record<NeedKind, string>;
  return descriptions[need.kind];
}

/**
 * Explica un slot obligatorio sin prendas, sin negar las que el usuario sí tiene.
 * @remarks El slot puede estar lleno y fallar sólo a una de las temperaturas.
 * @param {INeed} need - Carencia detectada.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {string}
 */
function describeMissingSlot(need: INeed, context: IHypothesisContext): string {
  const slotLabel = enumLabels.garmentSlot[need.slot].toLowerCase();
  const temperatures = temperaturesOf(need, context).join(' y ');
  const hasGarments = context.slots.some(
    ({ slot, availableCount }) => slot === need.slot && availableCount > 0,
  );
  if (hasGarments) {
    return `A ${temperatures} °C no le sirve ninguna de sus prendas de ${slotLabel}, y sin una adecuada no puede armar ningún conjunto.`;
  }
  const isAlwaysMissing = context.runs.every(run => run.scenario.missingSlots.includes(need.slot));
  const scope = isAlwaysMissing ? '' : ` a ${temperatures} °C`;
  return `No tiene ninguna prenda de ${slotLabel} y sin ella no puede armar ningún conjunto${scope}.`;
}

/**
 * Temperaturas de los escenarios que motivaron la carencia, de menor a mayor.
 * @param {INeed} need - Carencia detectada.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {number[]}
 */
function temperaturesOf(need: INeed, context: IHypothesisContext): number[] {
  const temperatures = context.runs
    .filter(run => need.scenarioIds.includes(run.spec.id))
    .map(run => run.spec.temperatureC);
  return [...new Set(temperatures)].sort((first, second) => first - second);
}

/**
 * Estilos de los escenarios que motivaron la carencia, sin repetir.
 * @param {INeed} need - Carencia detectada.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {string}
 */
function stylesOf(need: INeed, context: IHypothesisContext): string {
  const styles = context.runs
    .filter(run => need.scenarioIds.includes(run.spec.id))
    .map(run => enumLabels.styleArchetype[run.spec.styleTag].toLowerCase());
  return [...new Set(styles)].join(', ');
}

/**
 * Nombres de las prendas indicadas, en el orden en que se llevan.
 * @param {readonly string[]} garmentIds - Prendas a nombrar.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {string[]}
 */
function namesOf(garmentIds: readonly string[], context: IHypothesisContext): string[] {
  const names = new Map(context.input.garments.map(garment => [garment.id, garment.name]));
  return garmentIds.flatMap(garmentId => names.get(garmentId) ?? []);
}

/**
 * Etiquetas de los escenarios indicados.
 * @param {readonly string[]} scenarioIds - Escenarios a nombrar.
 * @param {IHypothesisContext} context - Clóset, catálogo y escenarios.
 * @returns {string[]}
 */
function labelsOf(scenarioIds: readonly string[], context: IHypothesisContext): string[] {
  return context.runs.filter(run => scenarioIds.includes(run.spec.id)).map(run => run.spec.label);
}

/**
 * Construye la prenda que el motor va a tratar como real. Nace confirmada y
 * disponible porque representa una compra hecha, no un borrador: si naciera sin
 * confirmar, el motor la descartaría y el análisis mediría siempre cero.
 * @param {IHypothesisDraft} draft - Prenda hipotética.
 * @param {number} index - Posición, para el id sintético.
 * @returns {Garment}
 */
function toHypotheticalGarment(draft: IHypothesisDraft, index: number): Garment {
  const suffix = String(index + 1).padStart(hypotheticalGarmentIdDigits, '0');
  return {
    id: `${hypotheticalGarmentIdPrefix}${suffix}`,
    name: `${draft.type.name} ${draft.colorName.toLowerCase()}`,
    slot: draft.type.slot,
    garmentTypeId: draft.type.id,
    garmentTypeName: draft.type.name,
    primaryColorHex: draft.colorHex,
    primaryColorName: draft.colorName,
    secondaryColorHex: null,
    pattern: 'SOLID',
    patternScale: 'NONE',
    material: 'OTHER',
    fit: 'REGULAR',
    formality: draft.type.defaultFormality,
    seasons: [...draft.type.typicalSeasons],
    weatherMinC: draft.type.defaultWeatherMinC,
    weatherMaxC: draft.type.defaultWeatherMaxC,
    brand: null,
    brandGuess: null,
    size: null,
    taggingStatus: 'CONFIRMED',
    status: 'ACTIVE',
    ownership: 'OWNED',
    wearCount: 0,
    lastWornAt: null,
    createdAt: new Date(0).toISOString(),
    photos: [],
    tagging: {
      status: 'CONFIRMED',
      version: null,
      taggedAt: null,
      model: null,
      jobStatus: null,
      attempts: 0,
      canRetry: false,
      costUsd: null,
      errorMessage: null,
      manualFields: [],
      reviewFields: [],
      personVisible: false,
      usableForTagging: true,
      unusableReason: null,
      notes: null,
    },
  };
}
