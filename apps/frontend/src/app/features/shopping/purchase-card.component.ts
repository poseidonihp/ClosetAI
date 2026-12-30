import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Loader, LucideAngularModule } from 'lucide-angular';
import {
  enumLabels,
  formalityLabel,
  type PurchaseCandidate,
  type PurchaseImpact,
  type PurchaseMeasurement,
  type PurchaseVerdict,
} from '@closetai/shared-types';
import type { IGarmentPreviewRequest, PurchaseAction } from './shopping.types';

const pairedContext = 'Ya la tienes · combina con la que evalúas';
const duplicateContext = 'Ya la tienes · se parece a la que evalúas';

/**
 * Una prenda que el usuario está pensando comprar: sus atributos revisables, lo
 * que midió el motor y el veredicto si ya lo pidió.
 * @class
 */
@Component({
  selector: 'closet-purchase-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule, RouterLink],
  host: { style: 'display: block' },
  templateUrl: './purchase-card.component.html',
  styleUrl: './purchase-card.component.scss',
})
export class PurchaseCardComponent {
  readonly candidate = input.required<PurchaseCandidate>();
  /** Medición gratis pedida en esta sesión, si la hay. */
  readonly measurement = input<PurchaseMeasurement | null>(null);
  /** True mientras hay una acción en vuelo, para no mandar dos veces lo mismo. */
  readonly busy = input<boolean>(false);
  /** Qué se está haciendo, para poder decirlo en vez de sólo bloquear el botón. */
  readonly busyAction = input<PurchaseAction | null>(null);
  /** False cuando el presupuesto del mes no da para pagar la redacción. */
  readonly evaluationAvailable = input<boolean>(true);

  readonly measured = output();
  readonly evaluated = output();
  readonly edited = output();
  readonly purchased = output();
  readonly dismissed = output();
  readonly reopened = output();
  readonly removed = output();
  readonly forgotten = output();
  /** El usuario quiere ver en su lista la brecha que el veredicto le propuso. */
  readonly alternativeOpened = output();
  /** El usuario quiere ver una de las prendas suyas que nombra la ficha. */
  readonly garmentPreviewed = output<IGarmentPreviewRequest>();

  protected readonly iconLoader = Loader;
  protected readonly labels = enumLabels;
  protected readonly formalityLabel = formalityLabel;

  protected readonly garment = computed(() => this.candidate().garment);
  protected readonly advice = computed(() => this.candidate().advice);
  protected readonly status = computed(() => this.advice()?.status ?? 'OPEN');

  /** Portada de la candidata, si ya subió alguna foto. */
  protected readonly cover = computed(() => this.garment().photos[0] ?? null);

  /**
   * Lo último que midió el motor: la medición de esta sesión o la guardada.
   * El clóset cambia después de pedir un veredicto, así que manda la reciente.
   */
  private readonly _latest = computed(() => this.measurement() ?? this.advice());

  protected readonly verdict = computed<PurchaseVerdict | null>(
    () => this._latest()?.verdict ?? null,
  );

  protected readonly verdictReason = computed(() => this._latest()?.verdictReason ?? null);

  /** Los números del motor, vengan de la medición o del veredicto guardado. */
  protected readonly impact = computed<PurchaseImpact | null>(() => this._latest()?.impact ?? null);

  protected readonly pairedGarments = computed(() => this._latest()?.pairedGarments ?? []);

  protected readonly duplicateGarments = computed(() => this._latest()?.duplicateGarments ?? []);

  /** True si el texto guardado defiende un veredicto distinto del recién medido. */
  protected readonly isAdviceOutdated = computed(() => {
    const advice = this.advice();
    return advice !== null && advice.verdict !== this.verdict();
  });

  /** True si ya se puede pedir la redacción: hay algo medido que contar. */
  protected readonly canEvaluate = computed(() => {
    const measurement = this.measurement();
    return measurement === null || measurement.canWriteAdvice;
  });

  /** Cuántos conjuntos nuevos abre: lo primero que se quiere saber. */
  protected readonly newOutfitsLabel = computed(() => {
    const impact = this.impact();
    if (impact === null) {
      return null;
    }
    const { outfitsUsingItEstimate: total, unlockedOutfitsEstimate: unlocked } = impact;
    const layered = impact.newLayerOutfitsEstimate;
    if (total === 0) {
      return 'Con tu clóset de hoy el motor no consigue armar ningún conjunto con ella.';
    }
    if (unlocked === 0 && layered > 0) {
      return `Te abre ${layered} ${newOutfitsNoun(layered)} cambiando la capa, sobre bases que ya tenías.`;
    }
    if (unlocked === 0) {
      return `No te abre conjuntos nuevos: entra en ${total}, sobre bases que ya podías armar.`;
    }
    return `Te abre ${unlocked} ${newOutfitsNoun(unlocked)}, de ${total} en los que entra.`;
  });

  /** En cuántos conjuntos una capa está a la altura de lo que ya tienes. */
  protected readonly layerFitLabel = computed(() => {
    const impact = this.impact();
    if (impact === null || impact.newLayerOutfitsEstimate === 0) {
      return null;
    }
    return impact.matchingLayerOutfitsEstimate === 0
      ? 'En ninguno queda tan bien como tu mejor opción de hoy.'
      : `En ${impact.matchingLayerOutfitsEstimate} queda igual o mejor que tu mejor opción de hoy.`;
  });

  /**
   * Si mejora la nota, con las dos cifras que lo demuestran.
   * Es null si no entra en ningún conjunto o si la medición es antigua.
   */
  protected readonly scoreLabel = computed(() => {
    const impact = this.impact();
    if (impact === null || impact.bestOutfitScore <= 0) {
      return null;
    }
    const scenario = impact.bestOutfitScenarioLabel;
    const context = scenario === null ? '' : ` (${lowercaseFirst(scenario)})`;
    return `${scoreHeadline(impact)} su mejor look saca ${impact.bestOutfitScore} de 100${context} y el tuyo de hoy, ${impact.baselineBestScore}.`;
  });

  /** Clase del distintivo del veredicto, para no repetir el `switch` en la plantilla. */
  protected readonly verdictClass = computed(() => {
    const verdict = this.verdict();
    if (verdict === 'RECOMMENDED') {
      return 'verdict-yes';
    }
    return verdict === 'NOT_RECOMMENDED' ? 'verdict-no' : 'verdict-maybe';
  });

  /** Aviso de privacidad cuando la foto incluye a una persona. */
  protected readonly showsPerson = computed(() => this.garment().tagging.personVisible);

  protected readonly isMeasuring = computed(() => this.busyAction() === 'measure');
  protected readonly isEvaluating = computed(() => this.busyAction() === 'evaluate');

  /** Etiqueta del botón del veredicto: pedirlo, repetirlo o esperar el que va. */
  protected readonly evaluateLabel = computed(() => {
    if (this.isEvaluating()) {
      return 'Pidiendo el veredicto…';
    }
    return this.advice() ? 'Volver a pedir el veredicto' : 'Pedir el veredicto · IA';
  });

  /**
   * Qué está esperando la ficha, en una frase. Sólo se anuncian las dos esperas
   * que el usuario nota: la del motor y la de la IA, que tarda segundos.
   */
  protected readonly waitingLabel = computed(() => {
    if (this.isMeasuring()) {
      return 'Midiendo tu clóset: metiendo la prenda y volviendo a armar conjuntos…';
    }
    if (this.isEvaluating()) {
      return 'Pidiéndole el veredicto a la IA. Puede tardar unos segundos; no cierres la página.';
    }
    return null;
  });

  /**
   * Pide ver una prenda con la que combina la candidata.
   * @param {string} garmentId - Prenda del clóset.
   * @returns {void}
   */
  protected previewPaired(garmentId: string): void {
    this.garmentPreviewed.emit({ garmentId, context: pairedContext });
  }

  /**
   * Pide ver una prenda que se parece a la candidata.
   * @param {string} garmentId - Prenda del clóset.
   * @returns {void}
   */
  protected previewDuplicate(garmentId: string): void {
    this.garmentPreviewed.emit({ garmentId, context: duplicateContext });
  }

  /**
   * Identificador de prueba del botón que abre una vista previa.
   * @param {'paired' | 'duplicate'} kind - Lista en la que aparece la prenda.
   * @param {string} garmentId - Prenda del clóset.
   * @returns {string}
   */
  protected previewTestId(kind: 'paired' | 'duplicate', garmentId: string): string {
    return `action-preview${kind}${garmentId.replaceAll('-', '')}-page`;
  }
}

/**
 * Pasa a minúscula sólo la inicial, para no romper unidades como "°C".
 * @param {string} text - Etiqueta que va a mitad de frase.
 * @returns {string}
 */
function lowercaseFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

/**
 * Concuerda "conjunto nuevo" con su cantidad.
 * @param {number} count - Cuántos conjuntos nuevos hay.
 * @returns {string}
 */
function newOutfitsNoun(count: number): string {
  return count === 1 ? 'conjunto nuevo' : 'conjuntos nuevos';
}

/**
 * Resume en pocas palabras qué le pasa a la mejor nota con la prenda.
 * @param {PurchaseImpact} impact - Lo que midió el motor.
 * @returns {string}
 */
function scoreHeadline(impact: PurchaseImpact): string {
  if (impact.bestOutfitScore > impact.baselineBestScore) {
    return 'Mejora tu nota:';
  }
  if (impact.scoreGainPoints > 0) {
    const noun = impact.scoreGainPoints === 1 ? 'punto' : 'puntos';
    return `Mejora tu nota hasta ${impact.scoreGainPoints} ${noun} en otro estilo o clima;`;
  }
  return impact.bestOutfitScore === impact.baselineBestScore
    ? 'Mantiene tu mejor nota:'
    : 'No mejora tu nota:';
}
