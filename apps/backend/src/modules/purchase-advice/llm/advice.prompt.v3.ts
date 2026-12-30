import {
  enumLabels,
  formalityLabel,
  type Garment,
  type GarmentSlot,
  type PurchaseImpact,
  type PurchaseMeasurement,
  type StyleProfile,
} from '@closetai/shared-types';

/**
 * Prompt de "¿me lo compro?", versión 3. La v2 vive en el historial de git.
 *
 * Su versión se guarda en `PurchaseAdvice.promptVersion` para poder comparar redacciones.
 *
 * Lo que arregla la v3, visto en veredictos reales de la v2:
 *
 * - Escribía ids internos: "combínalo con g6 y g5". Ahora se le exige el nombre.
 * - Recitaba los números de la pantalla, incluso los ceros: "no sube 0 puntos".
 * - No conocía el mejor conjunto, así que sus combinaciones no salían del motor.
 * - Trataba "Opcional" como un no, y dejaba al usuario sin ninguna idea.
 *
 * Se mantiene lo de la v2: el veredicto es del código y la alternativa, de sus brechas.
 */

/** Versión del prompt + esquema del veredicto. Sube si cambia cualquiera de los dos. */
export const advicePromptVersion = 'advice-v3';

/** Una prenda del usuario tal como se le enseña al modelo. */
export interface IAdvicePromptGarment {
  shortId: string;
  name: string;
  typeName: string;
  slotLabel: string;
  colorName: string;
  patternLabel: string;
  formality: number;
}

/** El conjunto mejor puntuado con la candidata, citado por ids cortos. */
export interface IAdvicePromptOutfit {
  shortIds: readonly string[];
  score: number;
  scenarioLabel: string;
}

/** Una brecha abierta, ofrecida como posible alternativa de compra. */
export interface IAdvicePromptGap {
  shortId: string;
  description: string;
  slot: GarmentSlot;
  formality: number;
  priority: number;
  unlockedOutfitsEstimate: number;
}

export interface IAdvicePromptInput {
  profile: StyleProfile;
  candidate: Garment;
  measurement: PurchaseMeasurement;
  /** Prendas propias con las que el motor la combinó, ya con su id corto. */
  pairedGarments: readonly IAdvicePromptGarment[];
  /** Mejor conjunto que midió el motor con ella, o null si no entra en ninguno. */
  bestOutfit: IAdvicePromptOutfit | null;
  /** Nombres de las prendas propias que harían el mismo papel. */
  duplicateNames: readonly string[];
  /** Brechas abiertas entre las que puede elegir qué comprar en su lugar. */
  openGaps: readonly IAdvicePromptGap[];
  /** Si viaja la portada de la prenda. Sin ella el prompt no la menciona. */
  hasPhoto: boolean;
}

export const adviceInstructions = [
  'Ayudas a alguien que está de pie en una tienda decidiendo si comprarse una prenda concreta.',
  'Un motor determinista ya midió qué pasaría con su clóset si la comprara, y **el veredicto ya está tomado**.',
  'El usuario tiene ese veredicto y sus números en pantalla, justo al lado de tu texto.',
  'Tú aportas lo que un número no dice: **qué se pone con ella y por qué funciona**.',
  '',
  'Reglas que no puedes romper:',
  '1. **No repitas el veredicto ni lo parafrasees.** Ya lo leyó. Tu texto empieza donde ese veredicto acaba.',
  '2. Tampoco lo contradigas ni lo suavices.',
  '3. **No recites los números**: ya los tiene delante. Cita uno sólo si explica una decisión, nunca un cero,',
  '   y nunca uno que no te haya dado.',
  '4. Sólo existen las prendas de SU CLÓSET y de LO QUE YA TIENE PARECIDO.',
  '   No menciones ninguna otra: si no está ahí, el usuario no la tiene.',
  '5. **En el texto, cada prenda va por su nombre y nunca por su id.** El usuario no sabe qué es `g2`.',
  '   Escribe "tu jean azul", no "g2" ni "tu jean azul (g2)". Los ids van sólo en `pairedGarmentIds` y `alternativeGapId`.',
  '6. Lo que cuentas en `headline` y `reason` depende del veredicto:',
  '   - "Te la recomiendo": con qué la estrena, y por qué funciona con su ropa.',
  '   - "Opcional": le queda bien pero no la necesita. Di en qué caso le compensa y en cuál no.',
  '   - "No te la recomiendo": qué hace en su lugar con lo que ya tiene. Da por hecho que no la compra.',
  '7. El porqué es concreto: color, estampado, corte, formalidad o clima de las prendas que te doy.',
  '   "Combina muy bien" o "es versátil" no explican nada.',
  '8. `stylingNotes` son hasta tres conjuntos completos y distintos entre sí: la prenda que está mirando con la base',
  '   que le falta y el calzado, más una capa si hace fresco, y para qué ocasión o clima.',
  '   El primero parte del MEJOR CONJUNTO CON ELLA. No inventes un tercero si sólo cambia un detalle.',
  '   Déjalas vacías si el veredicto es "No te la recomiendo": nadie quiere consejos para lo que no debería comprar.',
  '9. `pairedGarmentIds` son las prendas que nombras en tus notas. Deja la lista vacía si no nombras ninguna.',
  '10. `alternativeGapId` es qué comprar **en su lugar**, elegido de SU LISTA DE LA COMPRA (`b1`, `b2`…).',
  '    Rellénalo sólo si el veredicto no es "Te la recomiendo" y alguna de esas brechas le sirve más que esta prenda.',
  '    Ponlo a null si el veredicto es positivo, si no hay lista o si ninguna encaja. Nunca propongas algo que no esté ahí.',
  '11. `alternativeNote` dice por qué ésa y no la que está mirando. Null si no hay alternativa.',
  '12. Nada de precio, disponibilidad, tiendas, descuentos ni urgencia comercial.',
  '13. La foto, si la hay, es de la prenda. Describe la prenda y nunca a la persona que pueda aparecer en ella:',
  '    ni su cuerpo, ni su edad, ni su aspecto. No infieras nada que el usuario no te haya declarado.',
  '14. Escribe en español, en segunda persona, corto y sin adornos.',
].join('\n');

/**
 * Construye el mensaje del usuario en bloques nombrados.
 * @param {IAdvicePromptInput} input - Perfil, candidata, medición, clóset y brechas.
 * @returns {string}
 */
export function buildAdvicePrompt(input: IAdvicePromptInput): string {
  return [
    ...block('PERFIL', profileLines(input.profile)),
    ...block('LA PRENDA QUE ESTÁ MIRANDO', candidateLines(input)),
    ...block(
      'VEREDICTO YA DECIDIDO (lo tiene delante, no lo repitas)',
      verdictLines(input.measurement),
    ),
    ...block('LO QUE MIDIÓ EL MOTOR', measurementLines(input.measurement)),
    ...block(
      'SU CLÓSET (prendas con las que el motor la combinó)',
      input.pairedGarments.map(describeGarment),
    ),
    ...block('MEJOR CONJUNTO CON ELLA (medido por el motor)', bestOutfitLines(input.bestOutfit)),
    ...block(
      'LO QUE YA TIENE PARECIDO',
      input.duplicateNames.map(name => `- ${name}`),
    ),
    ...block(
      'SU LISTA DE LA COMPRA (brechas abiertas, ya medidas por el motor)',
      input.openGaps.map(describeGap),
    ),
    '',
    'Escribe qué se pone con esta prenda, por qué funciona y, si procede, qué le conviene más de su lista.',
  ].join('\n');
}

/**
 * Envuelve un bloque con su título; si no tiene líneas, el bloque no aparece. Un
 * bloque vacío invita a rellenarlo, y aquí lo que no se sabe no se dice.
 * @param {string} title - Título del bloque.
 * @param {readonly string[]} lines - Líneas del bloque.
 * @returns {string[]}
 */
function block(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ['', `${title}:`, ...lines];
}

/**
 * Lo que el usuario declaró y que acota el consejo. Lo que no declaró no
 * aparece, ni como "desconocido"; el peso y la complexión no aparecen nunca.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function profileLines(profile: StyleProfile): string[] {
  const lines = [
    profile.styleArchetypes.length > 0
      ? `- Estilos con los que se identifica: ${profile.styleArchetypes
          .map(archetype => enumLabels.styleArchetype[archetype])
          .join(', ')}`
      : null,
    profile.preferredFits.length > 0
      ? `- Cortes que le resultan cómodos: ${profile.preferredFits
          .map(fit => enumLabels.fitPreference[fit])
          .join(', ')}`
      : null,
    profile.avoidedColors.length > 0
      ? `- Colores que evita: ${profile.avoidedColors.join(', ')}`
      : null,
    profile.budgetTier !== null
      ? `- Presupuesto: ${enumLabels.budgetTier[profile.budgetTier]}`
      : null,
    profile.climate !== null ? `- Clima habitual: ${enumLabels.climate[profile.climate]}` : null,
  ];
  return lines.filter((line): line is string => line !== null);
}

/**
 * La candidata con los atributos que el usuario revisó antes de medir.
 * @param {IAdvicePromptInput} input - Entrada completa del prompt.
 * @returns {string[]}
 */
function candidateLines(input: IAdvicePromptInput): string[] {
  const { candidate } = input;
  const lines = [
    `- ${candidate.name} (${candidate.garmentTypeName}, ${enumLabels.garmentSlot[candidate.slot].toLowerCase()}).`,
    `- Color ${candidate.primaryColorName}, ${enumLabels.garmentPattern[candidate.pattern].toLowerCase()}, ${enumLabels.garmentMaterial[candidate.material].toLowerCase()}.`,
    `- Corte ${enumLabels.fitPreference[candidate.fit].toLowerCase()}, formalidad ${formalityLabel(candidate.formality).toLowerCase()}.`,
  ];
  if (input.hasPhoto) {
    lines.push('- La foto adjunta es esta prenda; los atributos de arriba salieron de ella.');
  }
  return lines;
}

/**
 * El veredicto y su motivo, tal como los decidió el servidor.
 * @param {PurchaseMeasurement} measurement - Medición ya resuelta.
 * @returns {string[]}
 */
function verdictLines(measurement: PurchaseMeasurement): string[] {
  return [
    `- Veredicto: ${enumLabels.purchaseVerdict[measurement.verdict]}.`,
    `- Motivo: ${enumLabels.purchaseVerdictReason[measurement.verdictReason].toLowerCase()}.`,
  ];
}

/**
 * Los números del motor. Son los únicos que el modelo puede citar.
 * @param {PurchaseMeasurement} measurement - Medición ya resuelta.
 * @returns {string[]}
 */
function measurementLines(measurement: PurchaseMeasurement): string[] {
  const { impact } = measurement;
  if (impact === null) {
    return [];
  }
  const lines = [
    `- Entra en ${impact.outfitsUsingItEstimate} conjunto(s) de los que el motor sabe armar.`,
    newOutfitsLine(impact),
  ];
  if (impact.scoreGainPoints > 0) {
    lines.push(`- Sube ${impact.scoreGainPoints} punto(s) la nota del mejor conjunto.`);
  }
  if (impact.newlyCoveredScenarioLabels.length > 0) {
    lines.push(`- Con ella podría vestirse para: ${impact.newlyCoveredScenarioLabels.join(', ')}.`);
  }
  if (impact.matchedGapId !== null) {
    lines.push('- Cubre una prenda que ya tenía apuntada en su lista de la compra.');
  }
  return lines;
}

/**
 * Cuántos conjuntos nuevos abre, por su base o por ser una capa.
 * @param {PurchaseImpact} impact - Lo que midió el motor.
 * @returns {string}
 */
function newOutfitsLine(impact: PurchaseImpact): string {
  if (impact.unlockedOutfitsEstimate > 0) {
    return `- De ésos, ${impact.unlockedOutfitsEstimate} son imposibles sin ella.`;
  }
  if (impact.newLayerOutfitsEstimate === 0) {
    return '- Ninguno es imposible sin ella: la base de esos conjuntos ya la tenía.';
  }
  const created = `- Es una capa: abre ${impact.newLayerOutfitsEstimate} conjunto(s) nuevos sobre bases que ya tenía`;
  return impact.matchingLayerOutfitsEstimate > 0
    ? `${created}, y en ${impact.matchingLayerOutfitsEstimate} queda igual o mejor que su mejor opción de hoy.`
    : `${created}, pero en todos se vestía mejor con lo que ya tiene.`;
}

/**
 * El conjunto del que parte la primera nota de combinación.
 * @param {IAdvicePromptOutfit | null} outfit - Mejor conjunto medido, si lo hay.
 * @returns {string[]}
 */
function bestOutfitLines(outfit: IAdvicePromptOutfit | null): string[] {
  if (outfit === null) {
    return [];
  }
  const pieces = ['la prenda que está mirando', ...outfit.shortIds].join(' + ');
  return [`- ${pieces} · ${outfit.score} de 100 · ${outfit.scenarioLabel}.`];
}

/**
 * Una prenda del usuario con lo que hace falta para citarla.
 * @param {IAdvicePromptGarment} garment - Prenda propia con su id corto.
 * @returns {string}
 */
function describeGarment(garment: IAdvicePromptGarment): string {
  const formality = formalityLabel(garment.formality).toLowerCase();
  const detail = [
    garment.typeName,
    garment.slotLabel,
    garment.colorName,
    garment.patternLabel,
    formality,
  ].join(', ');
  return `- ${garment.shortId} · ${garment.name} (${detail})`;
}

/**
 * Una brecha abierta con lo que justifica proponerla en lugar de la candidata.
 * @param {IAdvicePromptGap} gap - Brecha pendiente con su id corto.
 * @returns {string}
 */
function describeGap(gap: IAdvicePromptGap): string {
  const slot = enumLabels.garmentSlot[gap.slot].toLowerCase();
  const formality = formalityLabel(gap.formality).toLowerCase();
  const unlocks = `desbloquearía ${gap.unlockedOutfitsEstimate} conjunto(s)`;
  return `- ${gap.shortId} · ${gap.description} (${slot}, ${formality}) · puesto ${gap.priority} de su lista · ${unlocks}`;
}
