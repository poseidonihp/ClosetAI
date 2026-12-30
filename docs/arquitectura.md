# Arquitectura: decisiones por módulo

Complementa [CLAUDE.md](../CLAUDE.md), que manda en comandos, convenciones y reglas generales.
Aquí sólo hay decisiones que no se deducen leyendo el código y que parecen errores si no se
conoce el motivo: léelo antes de "arreglar" alguna.

## Infra de IA

[modules/ai/](../apps/backend/src/modules/ai/)

- `AiJobsService.reserve()` comprueba el presupuesto y crea el `AiJob` con su `idempotencyKey`
  (única por usuario) dentro de una transacción `Serializable`.
- **Dos techos**: `AI_MONTHLY_BUDGET_USD` por usuario y `AI_GLOBAL_MONTHLY_BUDGET_USD` para la
  instalación (opcional): el primero por N usuarios no acota nada y la clave es una. Los dos
  comparan con `exceedsBudget` ([ai-budget.util.ts](../apps/backend/src/modules/ai/ai-budget.util.ts)):
  gastar exactamente el techo se permite.
- El presupuesto se calcula **sobre `AiJob`** (estimado en vuelo + real terminado), no sobre
  `AiUsageLog`, que es la auditoría (`GET /api/ai/usage`): así no se cuenta dos veces.
- `@aiRateLimit()` ([rate-limit.decorator.ts](../apps/backend/src/common/rate-limit.decorator.ts))
  mete todos los endpoints pagados en un limitador común; sin él, los `@Throttle` sueltos se suman.
- `OpenAiClient` usa Responses API + Structured Outputs, devuelve texto crudo y clasifica el error
  en `AiProviderError` (`code` genérico para el usuario, `detail` técnico al log). Validar la
  salida es cosa de quien la pidió. `maxRetries: 0` a propósito: los intentos los cuenta `AiJob`
  (`AI_JOB_MAX_ATTEMPTS`); un fallo no reintentable agota el job de golpe.
- Timeouts: `AI_REQUEST_TIMEOUT_MS` y, para imagen, `AI_IMAGE_REQUEST_TIMEOUT_MS`.
- Un modelo sin tarifa en [openai-pricing.ts](../apps/backend/src/modules/ai/openai-pricing.ts) se
  cobra a la más cara conocida: la reserva no se queda corta, pero el costo registrado miente.
- **Prompts versionados**: si cambia un prompt o la forma de su entrada, sube su versión. La
  versión guardada en la fila es lo único que permite comparar resultados entre versiones.

## Etiquetado por visión

[garments/vision/](../apps/backend/src/modules/garments/vision/) y
[garment-tagging.service.ts](../apps/backend/src/modules/garments/garment-tagging.service.ts)

- El enum de tipos del JSON Schema se construye en runtime con el catálogo y la respuesta se
  revalida con Zod: `strict: true` reduce el riesgo, no lo elimina. El `slot` lo pone el catálogo.
- Prompt en [vision.prompt.v5.ts](../apps/backend/src/modules/garments/vision/vision.prompt.v5.ts);
  su versión va en `Garment.taggingVersion` (`visionTaggingVersion`).
- **Cada valor de estampado, material y corte va explicado en el prompt.** Sin glosario, v4 marcaba
  telas lisas como `FLORAL` o `ANIMAL` con confianza `HIGH`, y nadie lo notaba al confirmar.
- **El catálogo viaja con su formalidad y su rango térmico** y el modelo sólo los ajusta. Cuando los
  estimaba solo, toda camiseta quedaba en 30 °C y el motor la descartaba a 35 °C.
- **El orden de las propiedades del JSON Schema importa**: es el orden en que el modelo las genera.
  `usableForTagging` y `notes` van antes que los valores que dependen de ellas.
- Al negarse, el modelo dejaba `suggestedName` vacío, Zod lo rechazaba y el usuario veía un error en
  vez del motivo. Por eso el esquema lleva `minLength` y el prompt da un nombre para ese caso.
- Lo inequívoco se exige en el JSON Schema, no en la prosa (`seasons` lleva `minItems: 1`). Si
  aun así vuelve vacío, se usan las `typicalSeasons` del tipo, igual que el alta manual.
- Hasta `maxVisionImages` (4, en `shared-types` porque el cliente lo muestra), portada primero; el
  prompt dice que todas son la misma prenda. La clave de idempotencia lleva la huella de las fotos.
- El resultado es un **borrador** (`SUGGESTED`); el motor sólo usa `CONFIRMED`.
- `Garment.manualFields` impide que un reprocesamiento pise una corrección y se calcula contra lo
  guardado (el formulario reenvía la prenda entera). Sólo `force` sobrescribe y vuelve a pagar.
- `brandGuess` nunca toca `brand`; `attributeConfidence` es autoevaluación y no se muestra como %.
- `personVisible` es privacidad y no invalida nada. `usableForTagging = false` no escribe
  atributos y deja la prenda `FAILED`; una prenda ya `CONFIRMED` conserva su estado y datos.
- Nunca inferir género, peso o complexión de una imagen (riesgo 8 del plan).

## Motor de compatibilidad (Capa 1)

[stylist/engine/](../apps/backend/src/modules/stylist/engine/)

- **Código puro** sobre los DTO de `shared-types`: no conoce Prisma ni Nest. Los casos golden se
  escriben con objetos literales ([engine.fixtures.ts](../apps/backend/src/modules/stylist/engine/engine.fixtures.ts)).
- Reglas duras como arrays declarativos ([garment-rules.ts](../apps/backend/src/modules/stylist/engine/garment-rules.ts),
  [fit-rules.ts](../apps/backend/src/modules/stylist/engine/fit-rules.ts)), cada descarte con su
  motivo. Todos los umbrales viven en [engine.constants.ts](../apps/backend/src/modules/stylist/engine/engine.constants.ts).
- Las reglas de ajuste **jamás excluyen** una prenda por el cuerpo del usuario; sólo premian.
- Prendas opcionales ([candidates.ts](../apps/backend/src/modules/stylist/engine/candidates.ts)):
  la **capa entra cuando la temperatura la pide** (`needsLayerAt`), suba o no la nota; los
  **accesorios entran si no empeoran** más allá de `optionalPieceTolerance`.
- **Una sola capa por look** (`hasRedundantLayer` en
  [outfit-scoring.ts](../apps/backend/src/modules/stylist/engine/outfit-scoring.ts)). La segunda
  sólo cabe con frío (`outerwearTemperatureC`) y nunca es una sobrecamisa con chaqueta, salvo que el
  usuario pida esa prenda. Que suba la nota no basta: sumar prendas en rango diluye en `WEATHER` a
  la que está fuera, y así salían camisa + sobrecamisa + chaqueta a 13 °C. La misma regla decide los
  candidatos, el bloque `COMPOSICIÓN` y la validación del look.
- Cero candidatos devuelve un diagnóstico ([diagnostics.ts](../apps/backend/src/modules/stylist/engine/diagnostics.ts)),
  nunca una prenda inventada. No persiste nada: recalcular es gratis.
- `buildDraft` ([outfit-draft.ts](../apps/backend/src/modules/stylist/engine/outfit-draft.ts))
  valida un conjunto que llega de fuera con la misma definición de "look válido".
- `POST /api/stylist/looks/debug` expone elegibles, descartes y candidatos puntuados.

## Bucle de aprendizaje

[learning.ts](../apps/backend/src/modules/stylist/engine/learning.ts)

- **Cada motivo de rechazo alimenta su señal**: `COLOR` penaliza esas familias, `TOO_FORMAL` /
  `TOO_CASUAL` desplazan la formalidad, `UNCOMFORTABLE` esos cortes y `GARMENT_UNAVAILABLE` no
  enseña nada. Un "penaliza lo rechazado" único vaciaría el armario.
- El historial entra como dato en `IEngineInput.feedback`
  ([style-history.service.ts](../apps/backend/src/modules/stylist/style-history.service.ts)), así
  la Capa 1 sigue siendo pura. Cambiar la señal o los pesos sube `engineVersion`.

## Estilista LLM (Capa 2)

[stylist/llm/](../apps/backend/src/modules/stylist/llm/) y
[outfits.service.ts](../apps/backend/src/modules/stylist/outfits.service.ts)

- **No inventa ropa porque no puede**: las prendas viajan como ids cortos `g1..gN`, el JSON
  Schema declara `garmentId` como enum construido en runtime
  ([stylist.contract.ts](../apps/backend/src/modules/stylist/llm/stylist.contract.ts)) y el
  servidor resuelve cada id en [outfit-assembly.ts](../apps/backend/src/modules/stylist/llm/outfit-assembly.ts).
  El mapa se construye con las elegibles del motor, que sólo ve `GarmentsService.list(userId)`.
- **El modelo sólo devuelve texto**: slot, paleta, rango térmico y `styleTag` los calcula el motor.
- Un look inválido se descarta con su motivo (no se arregla) y no tira los demás. El tope de looks
  se cuenta sobre los **aceptados**.
- Sin candidatos no se llama al modelo. Todo lo generado se guarda con `generationSnapshot`.
- **Cada pulsación es una llamada nueva** (la clave de idempotencia lleva el número de
  generaciones previas); sólo un reintento tras fallo reutiliza la reserva.
- Prompt versionado en bloques nombrados ([stylist.prompt.v4.ts](../apps/backend/src/modules/stylist/llm/stylist.prompt.v4.ts));
  lo no declarado por el usuario no aparece. El bloque `COMPOSICIÓN` decide capa con
  `needsLayerAt` y nombra los accesorios; el enum incluye capas y accesorios elegibles que ningún
  candidato usó, porque la ocasión puede pedirlos.
- **El modelo ve ocho combinaciones variadas, no las ocho mejores** (`selectVaried` en
  [stylist-input.ts](../apps/backend/src/modules/stylist/llm/stylist-input.ts)): las mejores a secas
  repetían la misma parte de arriba y los tres looks salían iguales. La primera sí es la mejor.
- **No recibe la nota de ajuste que cuenta prendas** ("2 de 3 prendas…"): la copiaba en casi todos
  los looks. Las demás llegan como datos y el prompt prohíbe copiarlas.
- Los ids cortos que se le escapen al texto se cambian por el nombre al ensamblar
  ([short-ids.ts](../apps/backend/src/common/short-ids.ts), compartido con «¿Me lo compro?»). Los
  looks de v1 y v2 ya guardados los conservan: el mapa de ids no se persistió.
- Una camisa puede estar catalogada como `MID_LAYER`. El prompt aclara que no vale como parte de
  arriba; sin esa regla, al pedir variedad salía un look sin `TOP` y se descartaba.
- `Outfit` no tiene columna de confianza: un número sin calibrar se leería como probabilidad.

## Análisis de vacíos (Fase 5)

[wardrobe-gaps/](../apps/backend/src/modules/wardrobe-gaps/)

- [coverage/](../apps/backend/src/modules/wardrobe-gaps/coverage/) es código puro, probado con
  [coverage.fixtures.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/coverage.fixtures.ts).
  Escenarios = estilo × banda térmica a los dos lados de `layeringTemperatureC`.
- **Dos clases de sugerencia** (`GapNecessity`). `ESSENTIAL`, «Te falta»: slot vacío, sin abrigo con
  fresco o ningún conjunto llega a la formalidad del estilo. `UPGRADE`, «Te daría más opciones»: ya
  te vistes, pero una parte del cuerpo no tiene nada en una franja que piden tus estilos
  ([variety-needs.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/variety-needs.ts)). Sin la
  segunda, un clóset de 32 prendas con sólo tenis recibía «no hay nada que comprar»: la media del
  conjunto esconde el hueco, porque una camisa formal compensa unos tenis. Una mejora se busca para
  el clima declarado y, si ahí no hay ningún tipo, para la otra banda térmica: con 30 °C ningún
  abrigo encaja y nunca se proponía uno para cuando refresca.
- Lo que desbloquea una prenda se mide metiéndola en el clóset y repasando el motor, contado sobre
  el **núcleo** del look (no cuenta accesorios). Una mejora vale por los conjuntos que quedan a la
  altura del mejor de hoy (`competitiveOutfits`), no por los que crea: toda prenda crea alguno.
- **Un slot vacío y un abrigo que falta se proponen aunque la medida dé cero.** Con el abrigo se
  exigían 5 puntos y casi nunca los sube, así que no se proponía.
- La lista se reparte ([rank-gaps.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/rank-gaps.ts)):
  lo que falta va delante, máximo dos por parte del cuerpo y nunca dos con la misma formalidad.
- `appliesTo` ordena según la presentación declarada (o el género si falta) y sólo cede si no hay
  otra opción ([audience.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/audience.ts)).
- El color resta por repetirse: los neutros empatan en armonía y sin eso todo salía negro. Calzado y
  accesorios van en colores de cuero; si el usuario los evita todos, en los versátiles.
- La nota «ya puedes vestirte para todo» sale de las carencias (`essentialNeeds`), no de que falten
  candidatas: lo descartado o evitado desaparece de la lista, pero sigue sin cubrirse.
- Usa `emptyFeedback`: la cobertura es del clóset, no del historial. Sólo cuenta lo `CONFIRMED`.
- La Capa 2 sólo ordena y redacta (ids `h1..hN` como enum) y usa `OPENAI_STYLIST_MODEL`
  ([gaps.prompt.v2.ts](../apps/backend/src/modules/wardrobe-gaps/llm/gaps.prompt.v2.ts)). Recibe con
  qué prendas suyas se lleva cada una (`wornWith`) y **no recibe conteos ni notas**: v1 los recitaba
  todos. Tampoco se le pide el corte, que nadie mide y se inventaba. El código garantiza que lo que
  falta va primero y cambia por su nombre los ids que se escapen.
- `necessity` y `wornWith` viven en `analysisSnapshot`, sin columna; una brecha de `coverage-v1` sin
  ese dato se lee como `ESSENTIAL`. Una mejora abierta también cuenta como brecha en la Fase 7: una
  prenda que la cubra sale recomendada.
- Sin candidatas no se llama al modelo, y repetir sobre el mismo clóset no se paga
  (`analysisSnapshot`). Un análisis nuevo reemplaza las `OPEN` y conserva `PURCHASED` y
  `DISMISSED`; una descartada no se vuelve a proponer en ningún color, porque el color depende de las
  demás propuestas y cambia de un análisis a otro.
- `GET /api/wardrobe-gaps/coverage` es determinista y gratis.

## Render visual (Fase 6)

[stylist/render/](../apps/backend/src/modules/stylist/render/)

- Es **aspiracional**: se etiqueta como generado por IA y la ficha determinista sigue siendo la
  verdad. Un fallo del proveedor cierra el job y no toca el look.
- **El costo se confirma antes de gastarlo** con `GET /api/stylist/outfits/:id/render/quote`
  (gratis). Por eso calidad y tamaño salen del entorno, y no se ofrece `auto`.
- Cada pulsación confirmada es un render nuevo; sólo un reintento reutiliza la reserva.
- Viajan las fotos de las prendas del look, numeradas en
  [render.prompt.v1.ts](../apps/backend/src/modules/stylist/render/render.prompt.v1.ts);
  `promptVersion` y `promptUsed` quedan en `OutfitRender`.
- Privacidad: la cara queda fuera del plano y del perfil **nunca** entran peso ni complexión.
- Ajustes por modelo atados a su id: `input_fidelity` sólo a `supportsInputFidelity`
  (`gpt-image-2` lo rechaza con 400). La lista es de lo permitido, no de lo prohibido.
- Precio en tres tarifas (texto, imagen de entrada, imagen de salida); la de entrada cacheada no se
  aplica a propósito. Las cotas del estimador quedan por encima de lo real.
- Key `userId/outfitId/<archivo>`. Borrar el look borra sus renders por cascada y **sus archivos a
  mano**.

## ¿Me lo compro? (Fase 7)

[purchase-advice/](../apps/backend/src/modules/purchase-advice/)

- La candidata **es un `Garment`** con `ownership = CONSIDERED` (eje aparte de `GarmentStatus`):
  reutiliza subida, miniatura, media y etiquetado sin código nuevo.
- Dos barreras para que no entre en un look: `GarmentsService.list` filtra `OWNED` por defecto, y
  la candidata vive en `SUGGESTED`. Por eso `confirm()` del etiquetado la rechaza.
- `measureGarmentImpact` ([measure.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/measure.ts))
  lo comparte con la Fase 5. La candidata se clona `CONFIRMED`/`ACTIVE` antes de medir y se pide
  con `mustInclude` (si empata con otra que ya tienes, el beam la dejaría fuera). Las reglas duras
  se aplican aparte **sin** `mustInclude`.
- Tres números: `unlockedOutfitsEstimate` y `outfitsUsingItEstimate` (¿me hace falta?) y
  `bestOutfitScore` frente a `baselineBestScore` (¿queda bien con lo que tengo?).
- Abrir conjuntos nuevos sólo se recomienda si la mejor nota no baja. Si baja, es `CONDITIONAL` con
  `UNLOCKS_WEAKER_OUTFITS`. La ficha enseña primero los conjuntos nuevos y después la nota.
- **Capas** ([layer-outfits.ts](../apps/backend/src/modules/wardrobe-gaps/coverage/layer-outfits.ts)):
  cuentan aparte (`newLayerOutfitsEstimate`), con cuántos igualan o superan la mejor opción de hoy.
  Toda capa crea conjuntos, así que sólo se recomienda si sube la nota. Los dos números viven en
  `analysisSnapshot`, sin columna propia.
- `equivalentGarmentIds` recibe los duplicados: una segunda camisa blanca no desbloquea nada.
- **El veredicto lo decide el código** ([verdict.ts](../apps/backend/src/modules/purchase-advice/verdict.ts)):
  reglas declarativas, gana la primera y el orden es la regla. Usa el mismo `minScoreGainPoints`
  de la Fase 5, importado. Duplicado = mismo tipo, slot, familia de color y banda de formalidad
  ([duplicates.ts](../apps/backend/src/modules/purchase-advice/duplicates.ts)).
- Datos insuficientes (`UNUSABLE_IMAGE`, `PENDING_ATTRIBUTES`, `NO_CONFIRMED_WARDROBE`) dan
  `CONDITIONAL` con su motivo, sin números inventados y sin llamar al modelo.
- **Con qué combina** ([paired-garments.ts](../apps/backend/src/modules/purchase-advice/paired-garments.ts)):
  primero el mejor conjunto y luego una prenda por categoría. Por frecuencia a secas, los tenis
  dejaban fuera los pantalones. Es la misma lista que ve el modelo.
- El modelo sólo redacta y no repite el veredicto ([advice.prompt.v3.ts](../apps/backend/src/modules/purchase-advice/llm/advice.prompt.v3.ts)).
  Los ids cortos que se le escapen al texto se cambian por el nombre al ensamblar y al leer.
  Prendas como `g1..gN`; la alternativa sale de las brechas `OPEN` como `b1..bN` y sólo si el
  veredicto no es positivo. `alternativeLabel` copia el texto porque la brecha puede desaparecer.
- Viaja sólo la portada, con `detail: 'low'` atado a la tarea.
- Medir es gratis (`GET /api/purchase-advice/measure/:garmentId`) y re-evaluar sin cambios no se
  paga: `analysisSnapshot` incluye la versión del prompt.
- `PurchaseAdvice` es único por `garmentId`. "Ya la compré" (`POST .../:garmentId/purchase`) hace
  sus cuatro cambios en una transacción. `DELETE` borra el veredicto, **nunca la prenda**.

## Frontend por pantalla

- **Inactividad** ([session-idle.service.ts](../apps/frontend/src/app/core/auth/session-idle.service.ts)):
  refresca al 40 % de la ventana mientras haya actividad. Las marcas viven en `localStorage`, así
  que las pestañas comparten ventana. Actividad y refresh son marcas distintas, y volver a una
  pestaña comprueba la ventana sin renovarla.
- **Clóset**: se descarga completo y se filtra en memoria
  ([closet-filters.ts](../apps/frontend/src/app/features/closet/closet-filters.ts)). El filtro de
  color usa `colorFamilyFromHex` ([color.ts](../packages/shared-types/src/color.ts)), no la
  armonía HSL del motor. Una prenda `PENDING` o `FAILED` no enseña tipo ni color en la rejilla.
- **Ficha de look** ([features/looks/](../apps/frontend/src/app/features/looks/)):
  `LookCardComponent` sirve para las dos capas (con o sin `outfit`). Las acciones viven en
  [outfit-list.component.ts](../apps/frontend/src/app/features/looks/outfit-list.component.ts)
  vía `IOutfitActionsStore`. Fotos reales y renders nunca se mezclan en el visor.
- **Looks enseña una tanda, no un historial**: generar sustituye y entrar la deja en blanco
  (`reset()`). **Guardados** sí es historial y filtra en el servidor (`?favorite=true`), porque el
  listado sólo trae los treinta más recientes.
- **Qué comprar** ([features/shopping/](../apps/frontend/src/app/features/shopping/)): pestañas en
  `?tab=` ([shopping.types.ts](../apps/frontend/src/app/features/shopping/shopping.types.ts)). La
  página lee la pestaña del snapshot al entrar, así que cambiar de pestaña es `selectTab` y no un
  `routerLink`. Brechas y candidatas son historial y se recuperan al entrar.
- **Vista previa de prenda** ([garment-preview.component.ts](../apps/frontend/src/app/features/closet/garment-preview.component.ts)):
  sólo lectura; la abren las prendas que nombra "¿Me lo compro?" y sale del `ClosetStore`. En esa
  ficha, la medición de la sesión manda sobre el veredicto guardado.
- **Diálogo de prenda**: uno solo, con `mode` `CLOSET` (confirma), `CANDIDATE` (revisa sin
  confirmar) o `PURCHASE` (transición de compra), y `prefill` para el alta desde una brecha.
- **Cámara** ([camera-capture.component.ts](../apps/frontend/src/app/features/closet/camera-capture.component.ts)):
  `getUserMedia` propio, con `<input capture>` de respaldo sin contexto seguro. La vista previa se
  espeja, la foto no. El stream se corta al cerrar, al cambiar de cámara y al destruir.
- **Arrastre y pegado** ([image-drop.ts](../apps/frontend/src/app/features/closet/image-drop.ts)):
  filtra por MIME, nunca por extensión. Con el diálogo abierto, página y pestaña cortan sus
  manejadores. El pegado sólo se intercepta si trae imágenes.
- **Etiquetado** ([garment-tagging-panel.component.ts](../apps/frontend/src/app/features/closet/garment-tagging-panel.component.ts)):
  dice antes de pulsar si es un reintento gratis o una llamada pagada. Etiquetar una prenda nueva
  crea un borrador (`POST /api/garments/draft`); cerrar sin confirmar pregunta antes de borrarlo.
