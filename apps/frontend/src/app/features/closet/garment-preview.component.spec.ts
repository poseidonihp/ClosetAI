import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { Garment, GarmentPhoto } from '@closetai/shared-types';
import { GarmentPreviewComponent } from './garment-preview.component';

const secondPhoto: GarmentPhoto = {
  id: 'f2222222-2222-4222-8222-222222222222',
  sortOrder: 1,
  isPrimary: true,
  url: '/api/media?key=portada.webp',
  thumbUrl: '/api/media?key=portada-thumb.webp',
  width: 800,
  height: 1200,
};

/**
 * Pinta la vista previa de un jean con las fotos indicadas.
 * @param {GarmentPhoto[]} photos - Fotos de la prenda.
 * @returns {Promise<ComponentFixture<GarmentPreviewComponent>>}
 */
async function renderPreview(
  photos: GarmentPhoto[],
): Promise<ComponentFixture<GarmentPreviewComponent>> {
  const garment = {
    photos,
    name: 'Jean azul',
    slot: 'BOTTOM',
    garmentTypeName: 'Jean',
    primaryColorHex: '#3a5f96',
    primaryColorName: 'Azul',
    pattern: 'SOLID',
    material: 'DENIM',
    fit: 'REGULAR',
    formality: 2,
    brand: null,
    size: 'M',
  } as unknown as Garment;
  const fixture = TestBed.createComponent(GarmentPreviewComponent);
  fixture.componentRef.setInput('garment', garment);
  await fixture.whenStable();
  return fixture;
}

describe('GarmentPreviewComponent', () => {
  it('enseña la portada y omite los atributos que la prenda no tiene', async () => {
    const firstPhoto = { ...secondPhoto, id: 'otra', isPrimary: false, url: '/otra.webp' };
    const fixture = await renderPreview([firstPhoto, secondPhoto]);
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('img')?.getAttribute('src')).toBe(secondPhoto.url);
    expect(host.textContent).toContain('Talla');
    expect(host.textContent).not.toContain('Marca');
  });

  it('lo dice cuando la prenda no tiene foto, en vez de romper la imagen', async () => {
    const fixture = await renderPreview([]);
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('Esta prenda no tiene foto');
  });

  it('se cierra con Escape', async () => {
    const fixture = await renderPreview([]);
    let closedCount = 0;
    fixture.componentInstance.closed.subscribe(() => (closedCount += 1));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(closedCount).toBe(1);
  });
});
