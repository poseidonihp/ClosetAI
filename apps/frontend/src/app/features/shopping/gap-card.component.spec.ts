import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { WardrobeGap } from '@closetai/shared-types';
import { GapCardComponent } from './gap-card.component';

const loafers: WardrobeGap = {
  id: 'a1111111-1111-4111-8111-111111111111',
  status: 'OPEN',
  priority: 1,
  slot: 'FOOTWEAR',
  garmentTypeId: 'a2222222-2222-4222-8222-222222222222',
  garmentTypeName: 'Mocasines',
  colorName: 'Marrón',
  colorHex: '#5c4033',
  formality: 4,
  necessity: 'UPGRADE',
  description: 'mocasines marrones',
  reason: 'Todo tu calzado son tenis.',
  unlockedOutfitsEstimate: 0,
  referenceBrands: { luxury: [], affordable: [] },
  createdAt: '2026-12-23T12:00:00.000Z',
  resolvedAt: null,
  coverageVersion: 'test',
  promptVersion: 'test',
  modelUsed: null,
};

/**
 * Dibuja la tarjeta y devuelve la insignia que dice si es necesidad o mejora.
 * @param {Partial<WardrobeGap>} overrides - Campos que el caso fija.
 * @returns {Element | null}
 */
function badgeOf(overrides: Partial<WardrobeGap>): Element | null {
  const fixture = TestBed.createComponent(GapCardComponent);
  fixture.componentRef.setInput('gap', { ...loafers, ...overrides });
  fixture.detectChanges();
  const host: HTMLElement = fixture.nativeElement;
  return host.querySelector('[data-test="badge-necessity-gapcard"]');
}

describe('GapCardComponent', () => {
  it('distingue una mejora de algo que falta', () => {
    const upgrade = badgeOf({ necessity: 'UPGRADE' });
    const essential = badgeOf({ necessity: 'ESSENTIAL' });

    expect(upgrade?.textContent?.trim()).toBe('Te daría más opciones');
    expect(upgrade?.classList.contains('badge-need')).toBe(false);
    expect(essential?.textContent?.trim()).toBe('Te falta');
    expect(essential?.classList.contains('badge-need')).toBe(true);
  });
});
