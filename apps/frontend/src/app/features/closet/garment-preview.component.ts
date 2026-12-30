import {
  ChangeDetectionStrategy,
  Component,
  DOCUMENT,
  ElementRef,
  OnDestroy,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { enumLabels, formalityLabel, type Garment } from '@closetai/shared-types';
import { DialogComponent } from '../../shared/ui/dialog.component';
import type { IGarmentDetail } from './closet.types';

/**
 * Vista previa de una prenda del clóset: foto y atributos, sin editar nada.
 * @class
 */
@Component({
  selector: 'closet-garment-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogComponent],
  host: { '(document:keydown.escape)': 'closed.emit()' },
  templateUrl: './garment-preview.component.html',
  styleUrl: './garment-preview.component.scss',
})
export class GarmentPreviewComponent implements OnDestroy {
  readonly garment = input.required<Garment>();
  /** Por qué se está enseñando esta prenda, en una frase corta. */
  readonly context = input<string>('En tu clóset');

  readonly closed = output();

  /** Foto de portada, o null si la prenda no tiene ninguna. */
  protected readonly cover = computed(() => {
    const { photos } = this.garment();
    return photos.find(photo => photo.isPrimary) ?? photos[0] ?? null;
  });

  /** Atributos que ayudan a reconocer la prenda, ya traducidos. */
  protected readonly details = computed<IGarmentDetail[]>(() => {
    const garment = this.garment();
    const details = [
      { label: 'Tipo', value: garment.garmentTypeName },
      { label: 'Categoría', value: enumLabels.garmentSlot[garment.slot] },
      { label: 'Estampado', value: enumLabels.garmentPattern[garment.pattern] },
      { label: 'Material', value: enumLabels.garmentMaterial[garment.material] },
      { label: 'Corte', value: enumLabels.fitPreference[garment.fit] },
      { label: 'Formalidad', value: formalityLabel(garment.formality) },
      { label: 'Marca', value: garment.brand },
      { label: 'Talla', value: garment.size },
    ];
    return details.filter((detail): detail is IGarmentDetail => Boolean(detail.value));
  });

  private readonly _document = inject(DOCUMENT);
  private readonly _overlay = viewChild.required<ElementRef<HTMLElement>>('overlay');
  /** Elemento que abrió la vista previa, para devolverle el foco. */
  private readonly _opener = this._document.activeElement;

  /**
   * Lleva el foco a la vista previa en cuanto se pinta.
   * @constructor
   */
  constructor() {
    afterNextRender(() => this._overlay().nativeElement.focus());
  }

  /**
   * Devuelve el foco al elemento que abrió la vista previa.
   * @returns {void}
   */
  ngOnDestroy(): void {
    if (this._opener instanceof HTMLElement) {
      this._opener.focus();
    }
  }
}
