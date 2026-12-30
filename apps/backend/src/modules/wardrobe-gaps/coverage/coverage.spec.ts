import { describe, expect, it } from 'vitest';
import type { Garment, GapHypothesis } from '@closetai/shared-types';
import { basicCloset, makeGarment, makeProfile } from '../../stylist/engine/engine.fixtures';
import { analyzeCoverage } from './coverage';
import { versatileColors } from './coverage.constants';
import {
  coveredCloset,
  makeCoverageInput,
  makeType,
  minimalistProfile,
  testCatalog,
} from './coverage.fixtures';

/**
 * Casos golden del análisis de cobertura. Cubren lo que la Fase 5 promete: que la
 * lista de la compra salga de medir el clóset y no de opinar sobre él, que un
 * clóset ya cubierto devuelva vacío, y que lo descartado no vuelva a aparecer.
 */

const varietySlots = ['TOP', 'BOTTOM', 'FOOTWEAR', 'MID_LAYER', 'OUTERWEAR'] as const;
const minimalistLevels = [2, 3, 4] as const;

/**
 * Clóset con una prenda de cada formalidad minimalista en cada parte del cuerpo.
 * @returns {Garment[]}
 */
function completeCloset(): Garment[] {
  const pieces = varietySlots.flatMap(slot => minimalistLevels.map(level => ({ slot, level })));
  return [...pieces, { slot: 'ACCESSORY' as const, level: 3 }].map(({ slot, level }, index) =>
    makeGarment(
      `d0000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      `Prenda ${slot} ${level}`,
      slot,
      { formality: level },
    ),
  );
}

/**
 * Ids de las prendas hipotéticas propuestas.
 * @param {readonly GapHypothesis[]} hypotheses - Hipótesis del análisis.
 * @returns {string[]}
 */
function slugsOf(hypotheses: readonly GapHypothesis[]): string[] {
  return hypotheses.map(hypothesis => hypothesis.garmentTypeSlug);
}

describe('analyzeCoverage', () => {
  it('un clóset vacío no cubre nada y pide las tres piezas de la base', () => {
    const result = analyzeCoverage(makeCoverageInput([], { profile: minimalistProfile() }));

    expect(result.coverage.distinctOutfits).toBe(0);
    expect(result.coverage.uncoveredScenarioIds).toEqual(
      result.coverage.scenarios.map(scenario => scenario.id),
    );
    expect(new Set(result.hypotheses.map(hypothesis => hypothesis.slot))).toEqual(
      new Set(['TOP', 'BOTTOM', 'FOOTWEAR']),
    );
    expect(result.note).not.toBeNull();
  });

  it('el clóset básico de cinco prendas arma conjuntos pero no llega a lo formal', () => {
    const result = analyzeCoverage(
      makeCoverageInput(basicCloset(), {
        profile: makeProfile({ styleArchetypes: ['MINIMALIST', 'CLASSIC'], climate: 'WARM' }),
      }),
    );

    expect(result.coverage.distinctOutfits).toBeGreaterThan(0);
    expect(result.coverage.eligibleCount).toBe(basicCloset().length);
    // Formalidad 1–2 en todo el clóset: para CLASSIC (4–5) faltan piezas formales.
    expect(slugsOf(result.hypotheses)).toContain('mocasines');
    expect(result.hypotheses.every(hypothesis => hypothesis.formality >= 3)).toBe(true);
  });

  it('cada hipótesis declara qué desbloquea y ninguna se propone sin aportar nada', () => {
    const result = analyzeCoverage(
      makeCoverageInput(basicCloset(), { profile: minimalistProfile() }),
    );

    for (const hypothesis of result.hypotheses) {
      const aportaAlgo =
        hypothesis.unlockedOutfitsEstimate > 0 ||
        hypothesis.newlyCoveredScenarioIds.length > 0 ||
        hypothesis.priorityScore > 0;
      expect(aportaAlgo).toBe(true);
      expect(hypothesis.rationale.length).toBeGreaterThan(0);
    }
  });

  it('un clóset que cubre sus escenarios sólo recibe mejoras, y lo dice', () => {
    const result = analyzeCoverage(
      makeCoverageInput(coveredCloset(), { profile: minimalistProfile() }),
    );

    expect(result.coverage.uncoveredScenarioIds).toEqual([]);
    expect(result.hypotheses.length).toBeGreaterThan(0);
    expect(result.hypotheses.every(hypothesis => hypothesis.necessity === 'UPGRADE')).toBe(true);
    expect(result.note).toContain('no es urgente');
  });

  it('un clóset con todas las formalidades que pide su estilo no propone nada', () => {
    const result = analyzeCoverage(
      makeCoverageInput(completeCloset(), { profile: minimalistProfile() }),
    );

    expect(result.hypotheses).toEqual([]);
    expect(result.note).toContain('No hay nada que comprar');
  });

  it('una prenda descartada no se vuelve a proponer', () => {
    const input = makeCoverageInput(basicCloset(), { profile: minimalistProfile() });
    const [first] = analyzeCoverage(input).hypotheses;
    expect(first).toBeDefined();

    const withDismissal = analyzeCoverage({
      ...input,
      dismissed: [{ garmentTypeId: first?.garmentTypeId ?? '' }],
    });

    expect(slugsOf(withDismissal.hypotheses)).not.toContain(first?.garmentTypeSlug);
  });

  it('una prenda descartada tampoco vuelve en otro color', () => {
    const input = makeCoverageInput(basicCloset(), { profile: minimalistProfile() });
    const [first] = analyzeCoverage(input).hypotheses;
    const dismissed = [{ garmentTypeId: first?.garmentTypeId ?? '' }];
    const profile = minimalistProfile({ avoidedColors: [first?.colorName ?? ''] });

    // Sin el color que tenía al descartarla, el motor la propondría en otro.
    expect(slugsOf(analyzeCoverage({ ...input, profile }).hypotheses)).toContain(
      first?.garmentTypeSlug,
    );
    expect(slugsOf(analyzeCoverage({ ...input, profile, dismissed }).hypotheses)).not.toContain(
      first?.garmentTypeSlug,
    );
  });

  it('nunca propone un color que el usuario evita', () => {
    const result = analyzeCoverage(
      makeCoverageInput(basicCloset(), {
        profile: minimalistProfile({ avoidedColors: ['Negro'] }),
      }),
    );

    expect(result.hypotheses.length).toBeGreaterThan(0);
    expect(result.hypotheses.some(hypothesis => hypothesis.colorName === 'Negro')).toBe(false);
  });

  it('si evita todos los colores versátiles lo dice en vez de proponer uno', () => {
    const result = analyzeCoverage(
      makeCoverageInput(basicCloset(), {
        profile: minimalistProfile({
          avoidedColors: versatileColors.map(color => color.name),
        }),
      }),
    );

    expect(result.hypotheses).toEqual([]);
    expect(result.note).toContain('colores versátiles');
  });

  it('una prenda sin confirmar no cuenta como cobertura y el análisis lo avisa', () => {
    const pending = makeGarment('b1111111-1111-4111-8111-111111111111', 'Camisa sin revisar', 'TOP', {
      taggingStatus: 'SUGGESTED',
    });
    const result = analyzeCoverage(
      makeCoverageInput([...coveredCloset(), pending], { profile: minimalistProfile() }),
    );

    expect(result.coverage.eligibleCount).toBe(coveredCloset().length);
    expect(result.note).toContain('sin confirmar');
  });

  it('la matriz reparte las prendas por slot y por familia de color', () => {
    const result = analyzeCoverage(
      makeCoverageInput(basicCloset(), { profile: minimalistProfile() }),
    );

    const tops = result.coverage.slots.find(slot => slot.slot === 'TOP');
    expect(tops?.availableCount).toBe(2);
    expect(tops?.minFormality).toBe(1);
    expect(result.coverage.colors.map(color => color.family)).toContain('WHITE');
  });
});

describe('analyzeCoverage — un clóset que ya viste para todo', () => {
  /**
   * Clóset amplio cuyo único calzado son tenis.
   * @returns {Garment[]}
   */
  function sneakersOnlyCloset(): Garment[] {
    return [
      ...completeCloset().filter(garment => garment.slot !== 'FOOTWEAR'),
      makeGarment('e1111111-1111-4111-8111-111111111111', 'Tenis blancos', 'FOOTWEAR', {
        garmentTypeName: 'Tenis',
        formality: 2,
      }),
    ];
  }

  it('sugiere calzado formal a quien sólo tiene tenis: antes no proponía nada', () => {
    const result = analyzeCoverage(
      makeCoverageInput(sneakersOnlyCloset(), { profile: minimalistProfile() }),
    );

    expect(slugsOf(result.hypotheses)).toEqual(['mocasines']);
    expect(result.hypotheses[0]?.necessity).toBe('UPGRADE');
    expect(result.hypotheses[0]?.rationale).toContain('No tiene nada formal en calzado');
  });

  it('enseña la sugerencia con prendas que el usuario sí tiene', () => {
    const closet = sneakersOnlyCloset();
    const result = analyzeCoverage(makeCoverageInput(closet, { profile: minimalistProfile() }));
    const names = closet.map(garment => garment.name);
    const worn = result.hypotheses[0]?.wornWith ?? [];

    expect(worn.length).toBeGreaterThan(1);
    expect(worn.every(name => names.includes(name))).toBe(true);
    expect(result.hypotheses[0]?.wornForLabel).toContain('Minimalista');
  });

  it('no sugiere calzado formal si el estilo del usuario no lo pide', () => {
    const result = analyzeCoverage(
      makeCoverageInput(sneakersOnlyCloset(), {
        profile: minimalistProfile({ styleArchetypes: ['SPORTY'] }),
      }),
    );

    expect(slugsOf(result.hypotheses)).not.toContain('mocasines');
  });

  it('propone un solo accesorio cuando no hay ninguno', () => {
    const belts = ['Cinturón', 'Reloj'].map((name, index) =>
      makeType(`c0000000-0000-4000-8000-00000000010${index}`, name.toLowerCase(), name, 'ACCESSORY', {
        defaultFormality: 3,
        sortOrder: index,
      }),
    );
    const result = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'ACCESSORY'),
        { profile: minimalistProfile(), catalog: [...testCatalog(), ...belts] },
      ),
    );

    expect(result.hypotheses.map(hypothesis => hypothesis.garmentTypeName)).toEqual(['Cinturón']);
  });
});

describe('analyzeCoverage — abrigo, público y variedad', () => {
  it('sin ninguna capa y con fresco, el abrigo es lo primero que falta', () => {
    const result = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(
          garment => garment.slot !== 'OUTERWEAR' && garment.slot !== 'MID_LAYER',
        ),
        { profile: minimalistProfile() },
      ),
    );

    expect(result.hypotheses[0]?.slot).toBe('OUTERWEAR');
    expect(result.hypotheses[0]?.necessity).toBe('ESSENTIAL');
  });

  it('prefiere los tipos dirigidos al perfil, y sin declarar nada los admite todos', () => {
    const heels = makeType(
      'c0000000-0000-4000-8000-000000000200',
      'tacones',
      'Tacones',
      'FOOTWEAR',
      { appliesTo: 'FEMALE', defaultFormality: 4, sortOrder: 0 },
    );
    const catalog = [heels, ...testCatalog()];
    const propose = (overrides: Parameters<typeof minimalistProfile>[0]): string[] =>
      slugsOf(
        analyzeCoverage(
          makeCoverageInput(basicCloset(), { catalog, profile: minimalistProfile(overrides) }),
        ).hypotheses,
      );

    expect(propose({ presentationPreferences: ['MASCULINE'] })).not.toContain('tacones');
    expect(propose({ presentationPreferences: ['FEMININE'] })).toContain('tacones');
    expect(propose({ gender: 'MALE', presentationPreferences: ['ANDROGYNOUS'] })).toContain(
      'tacones',
    );
    expect(propose({})).toContain('tacones');
  });

  it('no llena la lista con la misma parte del cuerpo ni con un solo color', () => {
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(basicCloset(), { profile: minimalistProfile() }),
    );
    const perSlot = hypotheses.map(
      hypothesis => hypotheses.filter(other => other.slot === hypothesis.slot).length,
    );

    expect(hypotheses.length).toBeGreaterThan(1);
    expect(Math.max(...perSlot)).toBeLessThanOrEqual(2);
    expect(new Set(hypotheses.map(hypothesis => hypothesis.colorName)).size).toBeGreaterThan(1);
  });
});

describe('analyzeCoverage — sugerencias que se perdían', () => {
  it('propone calzado aunque el usuario evite los dos colores del cuero', () => {
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'FOOTWEAR'),
        { profile: minimalistProfile({ avoidedColors: ['negro', 'marrón'] }) },
      ),
    );
    const footwear = hypotheses.filter(hypothesis => hypothesis.slot === 'FOOTWEAR');

    expect(footwear.length).toBeGreaterThan(0);
    expect(footwear.map(hypothesis => hypothesis.colorName)).not.toContain('Negro');
    expect(footwear.map(hypothesis => hypothesis.colorName)).not.toContain('Marrón');
  });

  it('con clima cálido sugiere el abrigo que sólo sirve cuando refresca', () => {
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'OUTERWEAR'),
        { profile: minimalistProfile({ climate: 'HOT' }) },
      ),
    );

    expect(new Set(slugsOf(hypotheses))).toEqual(new Set(['chaqueta', 'blazer']));
    expect(hypotheses.every(hypothesis => hypothesis.necessity === 'UPGRADE')).toBe(true);
  });

  it('con clima frío sugiere la camisa formal que sólo sirve en el día templado', () => {
    const formalShirt = makeType(
      'c0000000-0000-4000-8000-000000000300',
      'camisa-formal',
      'Camisa formal',
      'TOP',
      { defaultFormality: 4, defaultWeatherMinC: 12, defaultWeatherMaxC: 32 },
    );
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'TOP' || garment.formality < 4),
        { profile: minimalistProfile({ climate: 'COLD' }), catalog: [formalShirt] },
      ),
    );

    expect(slugsOf(hypotheses)).toEqual(['camisa-formal']);
  });

  it('si algo sirve en el clima declarado, eso va antes que lo de la otra banda', () => {
    const layers = [
      { slug: 'sueter', defaultWeatherMaxC: 20 },
      { slug: 'cardigan', defaultWeatherMaxC: 22 },
    ].map(({ slug, defaultWeatherMaxC }, index) =>
      makeType(`c0000000-0000-4000-8000-00000000040${index}`, slug, slug, 'MID_LAYER', {
        defaultFormality: 3,
        sortOrder: index,
        defaultWeatherMaxC,
      }),
    );
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'MID_LAYER'),
        { profile: minimalistProfile({ climate: 'WARM' }), catalog: layers },
      ),
    );

    expect(slugsOf(hypotheses)).toEqual(['cardigan']);
  });
});

describe('analyzeCoverage — lo que se le cuenta al usuario', () => {
  const layerTypeIds = testCatalog()
    .filter(type => type.slot === 'OUTERWEAR')
    .map(type => type.id);

  /**
   * Clóset sin ninguna capa para el escenario fresco.
   * @returns {Garment[]}
   */
  function closetWithoutLayers(): Garment[] {
    return completeCloset().filter(
      garment => garment.slot !== 'OUTERWEAR' && garment.slot !== 'MID_LAYER',
    );
  }

  it('no dice que ya se viste para todo si evita el abrigo que le falta', () => {
    const { coverage, hypotheses, note } = analyzeCoverage(
      makeCoverageInput(
        closetWithoutLayers().filter(garment => garment.slot !== 'FOOTWEAR' || garment.formality < 4),
        { profile: minimalistProfile({ avoidedGarmentTypeIds: layerTypeIds }) },
      ),
    );

    expect(coverage.scenarios.some(scenario => scenario.needsLayer && !scenario.hasLayer)).toBe(
      true,
    );
    expect(slugsOf(hypotheses)).toEqual(['mocasines']);
    expect(note).toBeNull();
  });

  it('tampoco dice que lo cubre todo si descartó los abrigos y no queda nada que proponer', () => {
    const { hypotheses, note } = analyzeCoverage(
      makeCoverageInput(closetWithoutLayers(), {
        profile: minimalistProfile(),
        dismissed: layerTypeIds.map(garmentTypeId => ({ garmentTypeId })),
      }),
    );

    expect(hypotheses).toEqual([]);
    expect(note).not.toContain('cubre todos los escenarios');
    expect(note).toContain('no hay más prendas que proponerte');
  });

  it('no niega un calzado que sí tiene y que sólo falla cuando refresca', () => {
    const sandals = makeGarment('e2222222-2222-4222-8222-222222222222', 'Sandalias', 'FOOTWEAR', {
      garmentTypeName: 'Sandalias',
      weatherMinC: 22,
      weatherMaxC: 42,
    });
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        [...completeCloset().filter(garment => garment.slot !== 'FOOTWEAR'), sandals],
        { profile: minimalistProfile({ climate: 'WARM' }) },
      ),
    );
    const missing = hypotheses.find(hypothesis => hypothesis.necessity === 'ESSENTIAL');

    expect(missing?.slot).toBe('FOOTWEAR');
    expect(missing?.rationale).not.toContain('No tiene ninguna prenda');
    expect(missing?.rationale).toContain('A 12 °C no le sirve ninguna de sus prendas de calzado');
  });

  it('no dice que no puede armar ningún conjunto si con calor lleva un vestido', () => {
    const dress = makeGarment('e3333333-3333-4333-8333-333333333333', 'Vestido', 'FULL_BODY', {
      garmentTypeName: 'Vestido casual',
      weatherMinC: 18,
      weatherMaxC: 38,
    });
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput([...completeCloset().filter(garment => garment.slot !== 'TOP'), dress], {
        profile: minimalistProfile({ climate: 'WARM' }),
      }),
    );

    expect(hypotheses.find(hypothesis => hypothesis.slot === 'TOP')?.rationale).toBe(
      'No tiene ninguna prenda de parte de arriba y sin ella no puede armar ningún conjunto a 12 °C.',
    );
  });

  it('sin ninguna prenda del slot lo dice tal cual', () => {
    const { hypotheses } = analyzeCoverage(
      makeCoverageInput(
        completeCloset().filter(garment => garment.slot !== 'FOOTWEAR'),
        { profile: minimalistProfile() },
      ),
    );

    expect(hypotheses[0]?.rationale).toBe(
      'No tiene ninguna prenda de calzado y sin ella no puede armar ningún conjunto.',
    );
  });

  it('distingue un clóset demasiado formal de uno que no llega', () => {
    const rationalesFor = (level: number, style: 'SPORTY' | 'CLASSIC'): string[] =>
      analyzeCoverage(
        makeCoverageInput(
          completeCloset().map(garment => ({ ...garment, formality: level })),
          { profile: minimalistProfile({ styleArchetypes: [style] }) },
        ),
      )
        .hypotheses.filter(hypothesis => hypothesis.necessity === 'ESSENTIAL')
        .map(hypothesis => hypothesis.rationale);
    const [mostCasual, mostFormal] = [1, 5];
    const tooFormal = rationalesFor(mostFormal, 'SPORTY');
    const tooCasual = rationalesFor(mostCasual, 'CLASSIC');

    expect(tooFormal.length).toBeGreaterThan(0);
    expect(tooFormal.every(text => text.includes('demasiado formales'))).toBe(true);
    expect(tooCasual.length).toBeGreaterThan(0);
    expect(tooCasual.every(text => text.includes('llega a la formalidad'))).toBe(true);
  });
});
