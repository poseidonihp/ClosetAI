import {
  enumLabels,
  formalityLabel,
  type CoverageSlot,
  type GapHypothesis,
  type StyleProfile,
  type WardrobeCoverage,
} from '@closetai/shared-types';

/** Versión del prompt + esquema. La v1 vive en git; el porqué, en `docs/arquitectura.md`. */
export const gapsPromptVersion = 'gaps-v2';

export interface IGapsPromptInput {
  profile: StyleProfile;
  coverage: WardrobeCoverage;
  hypotheses: readonly GapHypothesis[];
}

export const gapsInstructions = [
  'Ayudas a una persona a decidir su próxima compra de ropa. Un motor ya probó cada prenda candidata en su clóset real.',
  'Ella lee tu texto en una tarjeta que ya muestra el tipo, el color, la formalidad y cuántos conjuntos abre. No ve los ids, ni los bloques de datos, ni estas reglas.',
  '',
  'QUÉ PROPONER',
  '1. Sólo existen las prendas de TE FALTA y TE DARÍA MÁS OPCIONES. No propongas ninguna otra.',
  '2. Devuélvelas todas, salvo la que choque con su PERFIL. No comentes las que quites.',
  '3. Primero las de TE FALTA. Dentro de cada grupo ya vienen ordenadas; cambia el orden sólo si su PERFIL lo justifica.',
  '',
  'CÓMO ESCRIBIR',
  '4. `description` es el tipo y el color que te doy, bien concordados: "mocasines marrones". Sin corte, tela ni ningún detalle que no esté en los datos.',
  '5. `reason` son dos frases cortas. La primera parte de lo que tiene hoy en esa parte del cuerpo, según LO QUE TIENE HOY, y dice qué hueco llena la prenda: "todo tu calzado son tenis".',
  '   La segunda dice con qué se la pondría, nombrando las prendas de SE LLEVA CON y para qué momento.',
  '   - En TE FALTA, deja claro qué no puede hacer hoy sin ella.',
  '   - En TE DARÍA MÁS OPCIONES, di además qué cambia en cómo se viste. No digas que la necesita ni que sin ella no puede: ya se viste sin ella.',
  '6. No recites números: ni conjuntos, ni puntos, ni notas, ni grados. Di "cuando refresca", no "a 13 °C".',
  '7. Nombra sus prendas cortas y como lo haría ella: "tu camisa de rayas". Los ids van sólo en `hypothesisId`.',
  '8. Sé concreto. Si la frase serviría para otra prenda de la lista, cámbiala. "Es versátil" o "eleva tus looks" no explican nada.',
  '9. No des a entender que tiene una prenda que no aparece en los datos.',
  '10. `referenceBrands` orientan sobre el estilo y el rango de precio en su país. No afirmes precio ni disponibilidad, y déjalas vacías si no tienes nada razonable.',
  '11. `note` es para un supuesto que deba conocer. Null en los demás casos.',
  '12. No cuentes cómo trabajas, tampoco en `note`: nada de motor, candidatas, datos, conjuntos indicados ni prendas que quitaste.',
  '13. Escribe en español, en segunda persona y sin urgencia comercial.',
].join('\n');

/**
 * Construye el mensaje del usuario en bloques nombrados.
 * @param {IGapsPromptInput} input - Perfil, cobertura y prendas candidatas.
 * @returns {string}
 */
export function buildGapsPrompt(input: IGapsPromptInput): string {
  const essentials = input.hypotheses.filter(candidate => candidate.necessity === 'ESSENTIAL');
  const upgrades = input.hypotheses.filter(candidate => candidate.necessity === 'UPGRADE');
  return [
    ...block('PERFIL', profileLines(input.profile)),
    ...block('LO QUE TIENE HOY', input.coverage.slots.map(describeSlot)),
    ...block('COLORES DE SU CLÓSET', paletteLines(input.coverage)),
    ...block('TE FALTA (sin esto no puede vestirse para algo)', essentials.map(describeHypothesis)),
    ...block(
      'TE DARÍA MÁS OPCIONES (ya puede vestirse sin esto)',
      upgrades.map(describeHypothesis),
    ),
    '',
    'Escribe la ficha de cada prenda.',
  ].join('\n');
}

/**
 * Envuelve un bloque con su título; si no tiene líneas, el bloque no aparece.
 * @param {string} title - Título del bloque.
 * @param {readonly string[]} lines - Líneas del bloque.
 * @returns {string[]}
 */
function block(title: string, lines: readonly string[]): string[] {
  if (lines.length === 0) {
    return [];
  }
  return ['', `${title}:`, ...lines];
}

/**
 * Lo que el usuario declaró y acota el consejo. Lo que no declaró no aparece.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function profileLines(profile: StyleProfile): string[] {
  const lines = [
    profile.gender !== null && profile.gender !== 'UNSPECIFIED'
      ? `- Género declarado: ${enumLabels.gender[profile.gender]}`
      : null,
    profile.styleArchetypes.length > 0
      ? `- Estilos con los que se identifica: ${profile.styleArchetypes
          .map(archetype => enumLabels.styleArchetype[archetype])
          .join(', ')}`
      : null,
    profile.avoidedColors.length > 0
      ? `- Colores que evita: ${profile.avoidedColors.join(', ')}`
      : null,
    profile.budgetTier !== null
      ? `- Presupuesto: ${enumLabels.budgetTier[profile.budgetTier]}`
      : null,
    placeLine(profile),
  ];
  return lines.filter((line): line is string => line !== null);
}

/**
 * País, moneda, ciudad y clima: es lo que acota las marcas de referencia.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string | null}
 */
function placeLine(profile: StyleProfile): string | null {
  const parts = [
    profile.city,
    profile.country,
    profile.currency,
    profile.climate === null ? null : enumLabels.climate[profile.climate],
  ].filter((part): part is string => part !== null && part.length > 0);
  return parts.length > 0 ? `- Dónde vive y con qué compra: ${parts.join(' · ')}` : null;
}

/**
 * Qué tipos de prenda tiene en una parte del cuerpo y en qué formalidad.
 * @param {CoverageSlot} slot - Fila de la matriz por slot.
 * @returns {string}
 */
function describeSlot(slot: CoverageSlot): string {
  const label = enumLabels.garmentSlot[slot.slot];
  if (slot.minFormality === null || slot.maxFormality === null) {
    return `- ${label}: ninguna prenda disponible.`;
  }
  const lowest = formalityLabel(slot.minFormality).toLowerCase();
  const highest = formalityLabel(slot.maxFormality).toLowerCase();
  const range = lowest === highest ? lowest : `de ${lowest} a ${highest}`;
  return `- ${label}: ${slot.typeNames.join(', ')} · ${range}.`;
}

/**
 * Familias de color del clóset en una línea, de más a menos presentes.
 * @param {WardrobeCoverage} coverage - Matriz ya calculada.
 * @returns {string[]}
 */
function paletteLines(coverage: WardrobeCoverage): string[] {
  return coverage.colors.length === 0
    ? []
    : [`- ${coverage.colors.map(color => color.label).join(', ')}.`];
}

/**
 * Una prenda candidata: qué es, qué hueco llena y con qué se lleva.
 * @param {GapHypothesis} hypothesis - Prenda hipotética evaluada.
 * @returns {string}
 */
function describeHypothesis(hypothesis: GapHypothesis): string {
  const slot = enumLabels.garmentSlot[hypothesis.slot].toLowerCase();
  const formality = formalityLabel(hypothesis.formality).toLowerCase();
  const name = `${hypothesis.garmentTypeName}, color ${hypothesis.colorName.toLowerCase()}`;
  const outfit =
    hypothesis.wornWith.length === 0
      ? ''
      : ` SE LLEVA CON: ${hypothesis.wornWith.join(' + ')} (${hypothesis.wornForLabel ?? ''}).`;
  return `- ${hypothesis.id} · ${name} (${slot}, ${formality}) · ${hypothesis.rationale}${outfit}`;
}
