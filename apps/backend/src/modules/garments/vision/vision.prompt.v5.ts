import {
  enumLabels,
  formalityLabel,
  maxFormality,
  minFormality,
  type FitPreference,
  type GarmentMaterial,
  type GarmentPattern,
} from '@closetai/shared-types';
import type { IVisionCatalogEntry } from './vision.types';

/** Qué cuenta como cada estampado; sin esto una tela lisa salía `FLORAL`. */
const patternGuide = {
  SOLID:
    'sin dibujo. Es lo habitual. Costuras, acolchado, textura, jaspeado, lavado, brillo, bolsillos y botones no son estampado.',
  STRIPED: 'rayas o franjas, también las finas o de tono parecido al fondo.',
  CHECKED: 'cuadros de dos o más colores. Un acolchado en rombos no cuenta.',
  FLORAL: 'flores u hojas dibujadas.',
  GRAPHIC:
    'un dibujo, un texto o un logo que ocupa buena parte del frente. El logo de un calzado o uno pequeño no cuenta.',
  ANIMAL: 'piel animal: leopardo, cebra, serpiente.',
  GEOMETRIC: 'figuras repetidas que no son rayas ni cuadros.',
  OTHER: 'un dibujo claro que no encaja en los anteriores: camuflaje, tie-dye, paisley.',
} satisfies Record<GarmentPattern, string>;

/** Indicios visibles de cada material, para no caer en `OTHER` por prudencia. */
const materialGuide = {
  COTTON: 'camisetas, sudaderas, camisas y chinos de aspecto corriente.',
  DENIM: 'tela de jean, de cualquier color.',
  WOOL: 'paño o lana, de superficie mate y afieltrada.',
  LINEN: 'trama irregular visible y arrugas marcadas.',
  LEATHER: 'cuero o piel, también en calzado.',
  SYNTHETIC: 'nailon o poliéster: acolchados, cortavientos, ropa y calzado deportivo.',
  SILK: 'brillo suave y caída fluida.',
  KNIT: 'punto grueso con la malla a la vista, como un suéter.',
  BLEND: 'sólo si una etiqueta muestra una mezcla o se ven dos telas.',
  OTHER: 'sólo si no hay ningún indicio del material.',
} satisfies Record<GarmentMaterial, string>;

/** Cómo se reconoce cada corte en la foto. */
const fitGuide = {
  SLIM: 'pegado al cuerpo o de pierna estrecha.',
  REGULAR: 'recto, con la costura del hombro en su sitio. Úsalo también en calzado y accesorios.',
  RELAXED: 'holgado, con algo de hombro caído o pierna ancha.',
  OVERSIZED: 'muy ancho, con el hombro claramente caído y la manga cerca del codo.',
} satisfies Record<FitPreference, string>;

/** Mensaje de sistema, versión 5. El porqué de cada regla está en `docs/arquitectura.md`. */
export const visionInstructions = [
  'Eres un catalogador de ropa. Recibes entre una y varias fotos de UNA MISMA prenda y devuelves sus atributos objetivos. Un motor arma conjuntos con estos datos: un valor inventado estropea el resultado.',
  '',
  'QUÉ MIRAR',
  '1. Todas las fotos son de la misma prenda, vista desde ángulos distintos o en detalle. Devuelve UN solo conjunto de atributos.',
  '2. La primera foto es la principal. Si aparece más ropa, describe la prenda protagonista de la primera foto e ignora el resto.',
  '3. Describe únicamente la prenda. Si aparece una persona, marca `personVisible` en true y no digas nada sobre ella: ni edad, ni género, ni complexión, ni tono de piel.',
  '4. Decide primero `usableForTagging`. Es false, con el motivo en `unusableReason`, en estos casos:',
  '   - un retrato o un primer plano de la cara donde no se distingue ninguna prenda;',
  '   - una foto que no es de ropa;',
  '   - la primera foto muestra varias prendas sueltas y ninguna es la protagonista. No elijas una al azar.',
  '   En los demás casos es true. Que alguien lleve la prenda puesta, junto con otra ropa, NO es motivo para false: se cataloga la protagonista.',
  '   Con false, pon "Prenda no identificable" en `suggestedName`, "Sin color" en `primaryColorName` y valores neutros en el resto.',
  '5. Escribe primero `notes`: qué prenda es, qué tela se ve y qué dibujo tiene, si lo tiene. Los demás campos deben coincidir con lo que escribas ahí.',
  '',
  'CÓMO ELEGIR CADA CAMPO',
  '6. Tipo: el más cercano del catálogo. Si ninguno encaja, el más genérico de esa parte del cuerpo. Para los que se confunden:',
  '   - bomber: puños y bajo de punto elástico;',
  '   - abrigo: paño de lana, aunque sea corto; una chaqueta de algodón o nailon con bolsillos no lo es;',
  '   - camisa formal: lisa y entallada, para llevar con traje, también con cuello mao; holgada o con bolsillos es casual.',
  '7. `pattern`:',
  ...guideLines(patternGuide),
  '   Si no puedes nombrar el dibujo y sus colores, es SOLID.',
  '8. `patternScale`: NONE si `pattern` es SOLID, y nunca NONE en otro caso. SMALL si el motivo mide menos de 2 cm, MEDIUM hasta 10 cm, LARGE si es mayor.',
  '9. `material`: manda la etiqueta de composición si se lee. Si no, el más probable por la tela que ves y el tipo de prenda, con `confidence` MEDIUM o LOW:',
  ...guideLines(materialGuide),
  '10. `fit`:',
  ...guideLines(fitGuide),
  '11. Color: #rrggbb de la tela con luz normal, ni de un brillo, ni de una sombra, ni del fondo. Si las fotos discrepan, manda la primera. `secondaryColorHex` sólo si un segundo color ocupa una parte visible, como franjas o un estampado; botones, cremalleras, costuras y etiquetas no cuentan.',
  '12. `formality`: parte de la del catálogo para ese tipo y muévela un punto como máximo: abajo si parece ropa de entrenar, como un chándal o una chaqueta con franjas en las mangas; arriba si se ve más arreglada que lo habitual en ese tipo.',
  '13. `weatherMinC` y `weatherMaxC`: parte del rango del catálogo para ese tipo. Muévelo sólo por algo visible, como un relleno grueso o una tela muy ligera, y no más de 5 °C por extremo. Usa null sólo si el catálogo no da rango.',
  '14. `seasons`: al menos una. Si la prenda sirve en cualquier época, lista las cuatro.',
  '15. `brandGuess`: sólo si lees sus letras o reconoces su logo en una foto. Si hay una etiqueta que no alcanzas a leer, o lo deduces por el estilo, pon null.',
  '16. `confidence`: HIGH si se ve directamente, MEDIUM si lo deduces por indicios, LOW si casi no hay evidencia.',
  '17. Escribe en español los campos de texto.',
].join('\n');

/**
 * Construye el mensaje del usuario con el catálogo y las escalas ya resueltas.
 * @param {readonly IVisionCatalogEntry[]} catalog - Tipos de prenda con sus valores habituales.
 * @param {number} photoCount - Cuántas fotos van adjuntas en esta petición.
 * @returns {string}
 */
export function buildVisionPrompt(
  catalog: readonly IVisionCatalogEntry[],
  photoCount: number,
): string {
  return [
    'CATÁLOGO DE TIPOS DE PRENDA (slug — nombre — parte del cuerpo — formalidad — temperatura cómoda):',
    ...catalog.map(
      entry =>
        `- ${entry.slug} — ${entry.name} — ${entry.slot} — ${entry.defaultFormality} — ${weatherRange(entry)}`,
    ),
    '',
    'ESCALA DE FORMALIDAD:',
    ...formalityScale(),
    '',
    'PARTES DEL CUERPO:',
    ...Object.entries(enumLabels.garmentSlot).map(([slot, label]) => `- ${slot}: ${label}`),
    '',
    photosLine(photoCount),
  ].join('\n');
}

/**
 * Convierte una guía de valores en líneas de lista del prompt.
 * @param {Record<string, string>} guide - Significado de cada valor del enum.
 * @returns {string[]}
 */
function guideLines(guide: Record<string, string>): string[] {
  return Object.entries(guide).map(([value, meaning]) => `   - ${value}: ${meaning}`);
}

/**
 * Describe el rango térmico habitual de un tipo de prenda.
 * @param {IVisionCatalogEntry} entry - Tipo de prenda del catálogo.
 * @returns {string}
 */
function weatherRange(entry: IVisionCatalogEntry): string {
  if (entry.defaultWeatherMinC === null || entry.defaultWeatherMaxC === null) {
    return 'sin rango';
  }
  return `${entry.defaultWeatherMinC} a ${entry.defaultWeatherMaxC} °C`;
}

/**
 * Dice cuántas fotos vienen, para no confundir un detalle con otra prenda.
 * @param {number} photoCount - Cuántas fotos van adjuntas.
 * @returns {string}
 */
function photosLine(photoCount: number): string {
  if (photoCount <= 1) {
    return 'Analiza la foto adjunta y devuelve los atributos de esa prenda.';
  }
  return `Van ${photoCount} fotos de la misma prenda; la primera es la principal. Analízalas juntas y devuelve un solo conjunto de atributos.`;
}

/**
 * Enumera la escala de formalidad con su etiqueta en español.
 * @returns {string[]}
 */
function formalityScale(): string[] {
  const levels: string[] = [];
  for (let level = minFormality; level <= maxFormality; level += 1) {
    levels.push(`- ${level}: ${formalityLabel(level)}`);
  }
  return levels;
}
