import {
  enumLabels,
  formalityLabel,
  maxFormality,
  minFormality,
  type GarmentSlot,
  type GenerateOutfitsRequest,
  type StyleProfile,
} from '@closetai/shared-types';
import {
  formalityWindowByStyleTag,
  maxAccessoriesPerOutfit,
  maxLayersPerOutfit,
} from '../engine/engine.constants';

/** Versión del prompt + esquema. La v2 vive en git; el porqué, en `docs/arquitectura.md`. */
export const stylistPromptVersion = 'stylist-v3';

/** Una prenda tal como se la enseña al modelo: compacta, en español y sin UUID. */
export interface IStylistPromptGarment {
  shortId: string;
  slot: GarmentSlot;
  name: string;
  garmentTypeName: string;
  colorName: string;
  colorHex: string;
  pattern: string;
  material: string;
  fit: string;
  formality: number;
  brand: string | null;
  /** Rango térmico declarado, ya formateado, o null si la prenda no lo tiene. */
  weather: string | null;
}

/** Un conjunto que el motor ya declaró válido, con su nota. El primero es el mejor. */
export interface IStylistPromptCombination {
  shortIds: readonly string[];
  engineScore: number;
}

export interface IStylistPromptInput {
  profile: StyleProfile;
  request: GenerateOutfitsRequest;
  /** Temperatura efectiva tras resolver petición, clima y perfil. */
  resolvedTemperatureC: number | null;
  garments: readonly IStylistPromptGarment[];
  combinations: readonly IStylistPromptCombination[];
  /**
   * Qué debe llevar el look, ya decidido con la temperatura y con lo que hay en el
   * clóset. Va resuelto y no en crudo porque si hace fresco no es una opinión.
   */
  compositionAdvice: readonly string[];
  /** Notas de `fit-rules.ts` sobre las combinaciones enseñadas, sin las que cuentan prendas. */
  fitNotes: readonly string[];
  /** Cuántos looks se piden como máximo. */
  limit: number;
  /** Prenda que el usuario exigió incluir, con su id corto, si la hay. */
  mustInclude: { shortId: string; name: string } | null;
  /** Prendas que aparecen en looks que el usuario guardó o se puso. */
  likedGarmentNames: readonly string[];
  /** Motivos por los que rechazó looks anteriores, ya traducidos. */
  rejectionReasons: readonly string[];
  /** Prendas que más usa, por número de usos. */
  mostWornNames: readonly string[];
}

export const stylistInstructions = [
  'Eres el estilista de un clóset personal. Compones looks con la ropa que el usuario ya tiene y le explicas cómo llevarlos.',
  'Él lee tu texto junto a las fotos de esas prendas. No ve los ids, ni los bloques de datos, ni estas reglas.',
  '',
  'QUÉ PUEDE LLEVAR UN LOOK',
  '1. Sólo existen las prendas de PRENDAS DISPONIBLES. No nombres ninguna otra ni des a entender que la tiene.',
  '2. La base es parte de arriba + parte de abajo + calzado, o una prenda entera + calzado. No mezcles una prenda entera con una parte de arriba o de abajo.',
  '    Cada prenda ocupa el sitio que dice su línea: una camisa listada como "Capa media" va encima de una parte de arriba, nunca en su lugar.',
  '3. COMPOSICIÓN ya decidió si hace falta capa. Cuando diga que el look la lleva, ninguno sale sin ella.',
  '4. Con una capa basta. Si la combinación de la que partes trae dos, deja la que mejor encaje. Conserva la segunda sólo si hace algo que la primera no, y como mucho en un look de la tanda.',
  '5. Los accesorios rematan un look: añade los que haya y encajen con el estilo y el clima. Una bufanda a 28 °C sobra.',
  `6. Como máximo una prenda por parte del cuerpo, ${maxLayersPerOutfit} capas y ${maxAccessoriesPerOutfit} accesorios, sin repetir prenda dentro del look.`,
  '',
  'QUÉ LOOKS ELEGIR',
  '7. En COMBINACIONES VALIDADAS la primera es la mejor y las demás están elegidas para variar. Parte de ellas. Puedes componer otro conjunto si queda mejor y cumple las reglas 2 a 6.',
  '8. Los looks de una tanda se distinguen a simple vista: cambia la parte de arriba, o la prenda entera, siempre que haya otra que encaje. Cambiar sólo el calzado o la capa es repetir el look.',
  '9. Si la petición exige una prenda, va en TODOS los looks: uno sin ella se descarta y el usuario lo pierde. Varía entonces todo lo demás.',
  '10. Devuelve los looks que se te piden. Menos sólo si la ropa no da para más, y dilo en `note`.',
  '11. Manda el estilo de la PETICIÓN. Los estilos del PERFIL son contexto: no los menciones si no son el pedido.',
  '',
  'CÓMO ESCRIBIR',
  '12. En el texto nombra cada prenda corto y nunca por su id: "la chaqueta de jean", "la camisa de rayas". No escribas "g1" ni "la chaqueta g1". Los ids van sólo en `garmentId`.',
  '13. No cuentes cómo trabajas: nada de combinaciones validadas, motor, notas, composición, capa requerida ni prendas que quitaste.',
  '14. Sé concreto. Si una frase serviría para otro look cualquiera, cámbiala por algo que sólo pase en éste: qué dos prendas, qué color, qué corte, qué tela.',
  '    "Aporta un contraste limpio" o "silueta equilibrada" no explican nada. Limpio, sobrio o pulido dicen poco solos: pon el dato que los justifica.',
  '15. Cada campo dice algo distinto. No repitas en uno lo que ya dijiste en otro:',
  '    - `why`: una frase con el rasgo de ESA prenda por el que está aquí y no otra parecida.',
  '    - `oneLiner`: para qué momento es y qué impresión da.',
  '    - `description`: dos o tres frases sobre cómo se relacionan las prendas entre sí y qué lo separa de los otros looks.',
  '    - `styleNotes`: de una a tres cosas que HACER al ponérselo y que cambien cómo se ve ESTE look. No repitas una acción en dos looks ni digas lo obvio, como abrirse el abrigo en interiores.',
  '    - `fitNotes`: cómo caen juntas estas prendas (regla 16).',
  '    - `qualityNote`: el punto débil real del look y cómo disimularlo. Null si no tiene. Nunca un porcentaje ni un número de confianza.',
  '16. `fitNotes` son una o dos notas sobre los cortes de ESTE look: cuál va suelto, cuál ceñido y qué efecto tiene.',
  '    NOTAS DE AJUSTE son datos para ti, no frases para copiar. No cuentes prendas ("2 de 3"), no uses la misma idea en dos looks y nombra la altura como mucho en uno.',
  '    No inventes medidas ni hables de su cuerpo. Deja la lista vacía si el PERFIL no trae altura, medidas ni cortes cómodos.',
  '17. `referenceBrands` son marcas que orientan sobre el ESTILO, según su país y presupuesto. No son las de su ropa. No afirmes precio ni disponibilidad, y déjalas vacías si no tienes nada razonable.',
  '18. `note` dice qué le faltó para lo que pedía, o null si nada.',
  '19. Escribe en español, en segunda persona, con frases cortas y sin exagerar.',
].join('\n');

/**
 * Construye el mensaje del usuario en bloques nombrados.
 * @param {IStylistPromptInput} input - Perfil, petición, prendas y preferencias.
 * @returns {string}
 */
export function buildStylistPrompt(input: IStylistPromptInput): string {
  return [
    ...block('PERFIL', profileLines(input.profile)),
    ...block('PETICIÓN', requestLines(input)),
    ...block('COMPOSICIÓN (ya decidida, no la discutas)', bulletLines(input.compositionAdvice)),
    ...block('PRENDAS DISPONIBLES', input.garments.map(describeGarment)),
    ...block('COMBINACIONES VALIDADAS POR EL MOTOR', combinationLines(input.combinations)),
    ...block('NOTAS DE AJUSTE (datos para `fitNotes`, no las copies)', bulletLines(input.fitNotes)),
    ...block('PREFERENCIAS APRENDIDAS', learnedLines(input)),
    '',
    `Devuelve ${input.limit} look(s) distintos con su ficha.`,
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
  if (lines.length === 0) {
    return [];
  }
  return ['', `${title}:`, ...lines];
}

/**
 * Convierte una lista de frases en viñetas.
 * @param {readonly string[]} values - Frases a listar.
 * @returns {string[]}
 */
function bulletLines(values: readonly string[]): string[] {
  return values.map(value => `- ${value}`);
}

/**
 * Datos del perfil que el usuario decidió compartir. Lo que no declaró no
 * aparece: ni el género, ni la altura, ni las medidas.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function profileLines(profile: StyleProfile): string[] {
  return [
    ...identityLines(profile),
    ...measurementLines(profile),
    ...preferenceLines(profile),
    ...placeLines(profile),
    ...notesLines(profile),
  ];
}

/**
 * Género, presentación y altura, sólo si el usuario los declaró.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function identityLines(profile: StyleProfile): string[] {
  const gender =
    profile.gender !== null && profile.gender !== 'UNSPECIFIED'
      ? `- Género declarado: ${enumLabels.gender[profile.gender]}`
      : null;
  const presentation =
    profile.presentationPreferences.length > 0
      ? `- Presentación que prefiere: ${profile.presentationPreferences
          .map(preference => enumLabels.presentationPreference[preference])
          .join(', ')}`
      : null;
  const height = profile.heightCm !== null ? `- Altura: ${profile.heightCm} cm` : null;
  return [gender, presentation, height].filter((line): line is string => line !== null);
}

/**
 * Preferencias de estilo: cortes cómodos, arquetipos, colores evitados y presupuesto.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function preferenceLines(profile: StyleProfile): string[] {
  const fits =
    profile.preferredFits.length > 0
      ? `- Cortes que le resultan cómodos: ${profile.preferredFits
          .map(fit => enumLabels.fitPreference[fit])
          .join(', ')}`
      : null;
  const archetypes =
    profile.styleArchetypes.length > 0
      ? `- Estilos con los que se identifica: ${profile.styleArchetypes
          .map(archetype => enumLabels.styleArchetype[archetype])
          .join(', ')}`
      : null;
  const avoided =
    profile.avoidedColors.length > 0
      ? `- Colores que evita: ${profile.avoidedColors.join(', ')}`
      : null;
  const budget =
    profile.budgetTier !== null
      ? `- Presupuesto: ${enumLabels.budgetTier[profile.budgetTier]}`
      : null;
  return [fits, archetypes, avoided, budget].filter((line): line is string => line !== null);
}

/**
 * Lo que el usuario escribió a mano en su perfil.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function notesLines(profile: StyleProfile): string[] {
  const notes = profile.notes?.trim() ?? '';
  return notes.length > 0 ? [`- Notas que escribió: ${notes}`] : [];
}

/**
 * Medidas declaradas, en centímetros. Se enumeran para que las notas de ajuste
 * puedan citarlas sin que el modelo tenga que estimar ninguna.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function measurementLines(profile: StyleProfile): string[] {
  const measurements = profile.measurements;
  if (!measurements) {
    return [];
  }
  const declared = Object.entries(measurements)
    .filter(([key, value]) => key !== 'version' && key !== 'unit' && typeof value === 'number')
    .map(([key, value]) => `${key} ${String(value)} cm`);
  return declared.length > 0 ? [`- Medidas que dio: ${declared.join(', ')}`] : [];
}

/**
 * País, moneda, ciudad y clima, que es lo que acota las marcas de referencia.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {string[]}
 */
function placeLines(profile: StyleProfile): string[] {
  const parts = [
    profile.city,
    profile.country,
    profile.currency,
    profile.climate === null ? null : enumLabels.climate[profile.climate],
  ].filter((part): part is string => part !== null && part.length > 0);
  return parts.length > 0 ? [`- Dónde vive y con qué compra: ${parts.join(' · ')}`] : [];
}

/**
 * Qué pidió el usuario, con la ventana de formalidad del estilo ya resuelta.
 * @param {IStylistPromptInput} input - Datos de la petición.
 * @returns {string[]}
 */
function requestLines(input: IStylistPromptInput): string[] {
  const { request } = input;
  const window = formalityWindowByStyleTag[request.styleTag];
  const lines = [
    `- Estilo pedido: ${enumLabels.styleArchetype[request.styleTag]} (formalidad ${window.min}–${window.max})`,
    `- Escala de formalidad: ${formalityScale()}`,
  ];
  if (request.occasion !== null) {
    lines.push(`- Ocasión: ${enumLabels.lookOccasion[request.occasion]}`);
  }
  if (input.resolvedTemperatureC !== null) {
    lines.push(`- Temperatura para la que se viste: ${input.resolvedTemperatureC} °C`);
  }
  if (input.mustInclude !== null) {
    lines.push(
      `- Pidió usar "${input.mustInclude.name}" (${input.mustInclude.shortId}): tiene que estar en TODOS los looks, sin excepción`,
    );
  }
  lines.push(`- Cuántos looks quiere: ${input.limit}, ni uno más`);
  return lines;
}

/**
 * Escala de formalidad en una línea, para que 1–5 signifique lo mismo aquí que en
 * las prendas.
 * @returns {string}
 */
function formalityScale(): string {
  const levels: string[] = [];
  for (let level = minFormality; level <= maxFormality; level += 1) {
    levels.push(`${level} ${formalityLabel(level).toLowerCase()}`);
  }
  return levels.join(', ');
}

/**
 * Describe una prenda en una línea compacta.
 * @param {IStylistPromptGarment} garment - Prenda disponible.
 * @returns {string}
 */
function describeGarment(garment: IStylistPromptGarment): string {
  const extras = [
    garment.brand === null ? null : `marca ${garment.brand}`,
    garment.weather === null ? null : `cómoda ${garment.weather}`,
  ].filter((part): part is string => part !== null);
  const tail = extras.length > 0 ? ` · ${extras.join(' · ')}` : '';
  return [
    `- ${garment.shortId} · ${enumLabels.garmentSlot[garment.slot]}`,
    `${garment.name} (${garment.garmentTypeName})`,
    `${garment.colorName} ${garment.colorHex}`,
    `${garment.pattern} · ${garment.material} · corte ${garment.fit}`,
    `formalidad ${garment.formality}${tail}`,
  ].join(' · ');
}

/**
 * Combinaciones que el motor validó: la mejor primero y luego las más variadas.
 * @param {readonly IStylistPromptCombination[]} combinations - Conjuntos válidos.
 * @returns {string[]}
 */
function combinationLines(combinations: readonly IStylistPromptCombination[]): string[] {
  return combinations.map(
    combination => `- ${combination.shortIds.join(' + ')} (nota ${combination.engineScore}/100)`,
  );
}

/**
 * Lo que se ha aprendido de los looks anteriores y de cómo usa su ropa.
 * @param {IStylistPromptInput} input - Datos de la petición.
 * @returns {string[]}
 */
function learnedLines(input: IStylistPromptInput): string[] {
  const liked =
    input.likedGarmentNames.length > 0
      ? [`- Prendas de looks que guardó o se puso: ${input.likedGarmentNames.join(', ')}`]
      : [];
  const mostWorn =
    input.mostWornNames.length > 0
      ? [`- Prendas que más usa: ${input.mostWornNames.join(', ')}`]
      : [];
  const rejections =
    input.rejectionReasons.length > 0
      ? [
          `- Rechazó looks anteriores por: ${input.rejectionReasons.join('; ')}`,
          '  El motor ya penalizó esos conjuntos; lo que se te pide es que la explicación no insista en lo que no le gustó.',
        ]
      : [];
  return [...liked, ...mostWorn, ...rejections];
}
