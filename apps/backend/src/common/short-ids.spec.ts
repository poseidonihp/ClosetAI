import { describe, expect, it } from 'vitest';
import { replaceShortIds } from './short-ids';

/**
 * La red que impide que un id interno llegue a la pantalla.
 */

const names = new Map([
  ['g1', 'Chaqueta de jean negra'],
  ['g12', 'Tenis blancos'],
]);

describe('replaceShortIds', () => {
  it('cambia el id por el nombre, también entre comillas invertidas', () => {
    expect(replaceShortIds('El negro de g1 y el blanco de `g12`.', names)).toBe(
      'El negro de Chaqueta de jean negra y el blanco de Tenis blancos.',
    );
  });

  it('quita el id entre paréntesis que acompaña a un nombre ya escrito', () => {
    expect(replaceShortIds('Tu chaqueta (g1) abierta.', names)).toBe('Tu chaqueta abierta.');
  });

  it('reconoce también los ids de las prendas candidatas', () => {
    expect(replaceShortIds('No incluyo h2.', new Map([['h2', 'mocasines']]))).toBe(
      'No incluyo mocasines.',
    );
  });

  it('no toca un id desconocido ni una palabra que lo contiene', () => {
    expect(replaceShortIds('g99 y log12', names)).toBe('g99 y log12');
  });
});
