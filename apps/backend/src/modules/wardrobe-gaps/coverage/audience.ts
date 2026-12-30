import type {
  AppliesTo,
  GarmentType,
  PresentationPreference,
  StyleProfile,
} from '@closetai/shared-types';

/** A quién se dirigen los tipos que encajan con cada presentación declarada. */
const audiencesByPresentation = {
  MASCULINE: ['MALE'],
  FEMININE: ['FEMALE'],
  ANDROGYNOUS: ['MALE', 'FEMALE'],
  NEUTRAL: ['MALE', 'FEMALE'],
} as const satisfies Record<PresentationPreference, readonly AppliesTo[]>;

/**
 * Deja primero los tipos dirigidos al perfil; si no hay ninguno, los deja todos.
 * @remarks `appliesTo` ordena lo que se sugiere; nunca impide registrar una prenda.
 * @param {readonly GarmentType[]} types - Tipos del catálogo que cubren la carencia.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {GarmentType[]}
 */
export function preferSuitedTypes(
  types: readonly GarmentType[],
  profile: StyleProfile,
): GarmentType[] {
  const audiences = declaredAudiences(profile);
  if (audiences === null) {
    return [...types];
  }
  const suited = types.filter(
    type => type.appliesTo === 'BOTH' || audiences.includes(type.appliesTo),
  );
  return suited.length > 0 ? suited : [...types];
}

/**
 * Públicos que encajan con lo que declaró el usuario, o null si no declaró nada.
 * @remarks Manda la presentación que prefiere; el género sólo cuenta si falta.
 * @param {StyleProfile} profile - Perfil del usuario.
 * @returns {readonly AppliesTo[] | null}
 */
function declaredAudiences(profile: StyleProfile): readonly AppliesTo[] | null {
  if (profile.presentationPreferences.length > 0) {
    return profile.presentationPreferences.flatMap(preference => [
      ...audiencesByPresentation[preference],
    ]);
  }
  return profile.gender === 'MALE' || profile.gender === 'FEMALE' ? [profile.gender] : null;
}
