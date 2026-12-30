# CLAUDE.md

Guía para Claude Code en este repositorio. Es la **única fuente de verdad** de comandos y
convenciones: si algo cambia, se cambia aquí y no se duplica en otro documento.

## Proyecto

closetAI: fotografías una prenda, la IA la cataloga y te arma looks **usando sólo prendas que ya
tienes**, más un análisis aparte de qué te falta comprar. Web responsive e instalable como PWA.

**Estado: fases 0 a 8 completas.** La tabla de estado de [plan.md](plan.md) manda: actualízala al
cerrar una fase, no antes de cumplir su verificación.

| Documento                                    | Léelo cuando                                                    |
| -------------------------------------------- | --------------------------------------------------------------- |
| [docs/arquitectura.md](docs/arquitectura.md) | vayas a tocar IA, motor, estilista, vacíos, render, compra o UI |
| [docs/despliegue.md](docs/despliegue.md)     | el cambio afecte a producción (mini PC + Cloudflare Tunnel)     |
| [plan.md](plan.md)                           | necesites el modelo de datos o el diseño del motor por fases    |
| [examplepng.png](examplepng.png)             | trabajes en la ficha de look: es su especificación visual       |

## Comandos

Desde la raíz salvo que se indique otra cosa. Node 22.22.3+ o 24.15+ (lo exige Angular 22) y
pnpm 11+.

| Tarea                                | Comando                                           |
| ------------------------------------ | ------------------------------------------------- |
| Instalar dependencias                | `pnpm install`                                    |
| Dev (backend + frontend en paralelo) | `pnpm dev`                                        |
| Build de todo                        | `pnpm build`                                      |
| Typecheck de todo                    | `pnpm typecheck`                                  |
| Tests unitarios                      | `pnpm test`                                       |
| Lint (ESLint, todo el repo)          | `pnpm lint`                                       |
| Formato / comprobar formato          | `pnpm format` / `pnpm format:check`               |
| Sólo backend                         | `pnpm --filter @closetai/backend dev`             |
| Sólo frontend                        | `pnpm --filter @closetai/frontend dev`            |
| Migración de desarrollo              | `pnpm --filter @closetai/backend prisma:migrate`  |
| Migración en despliegue              | `pnpm --filter @closetai/backend prisma:deploy`   |
| Regenerar cliente Prisma             | `pnpm --filter @closetai/backend prisma:generate` |
| Prisma Studio                        | `pnpm --filter @closetai/backend prisma:studio`   |
| Reset de la base (destructivo)       | `pnpm --filter @closetai/backend db:reset`        |
| Sembrar el catálogo de prendas       | `pnpm --filter @closetai/backend db:seed`         |
| Generar par RSA para el login        | `pnpm --filter @closetai/backend gen:rsa`         |
| Regenerar los iconos de la PWA       | `pnpm --filter @closetai/backend gen:icons`       |

Frontend en `http://localhost:4200`, backend en `http://localhost:3000` y Swagger en
`http://localhost:3000/docs` (apagado con `NODE_ENV=production`). El dev server hace proxy de
`/api` y `/health` ([proxy.conf.json](apps/frontend/proxy.conf.json)): el frontend **siempre** usa
rutas relativas, nunca `localhost:3000`.

CI ([ci.yml](.github/workflows/ci.yml)) corre `format:check`, `lint`, `typecheck`, `test` y
`build`. Las cinco funcionan de verdad: si una falla, está rota de verdad.

## Arquitectura

```
apps/backend/           NestJS 10 + Fastify 4, Prisma 6 + PostgreSQL, Zod 3
apps/frontend/          Angular 22 standalone zoneless + Tailwind 4
packages/shared-types/  esquemas Zod + tipos, compartidos front/back
packages/config/        tsconfig-base.json + prettier-base.json
storage/                uploads locales de desarrollo (gitignored)
```

Patrones del proyecto hermano `journal` **adaptados, no copiados**: no asumas que sirven tal cual.

### shared-types

- Paquete **compilado** (`main`/`types` apuntan a `dist/`). Si editas un esquema a media sesión,
  las apps siguen viendo el `dist/` viejo: deja corriendo
  `pnpm --filter @closetai/shared-types dev` o recompila. Todo archivo nuevo se reexporta desde
  [src/index.ts](packages/shared-types/src/index.ts).
- Los enums se guardan y viajan en inglés; sus etiquetas en español viven en `enumLabels`
  ([enums.ts](packages/shared-types/src/enums.ts)). Cada enum de Prisma tiene su gemelo Zod y su
  etiqueta: el `satisfies Record<T, string>` rompe la compilación si falta una.

### Backend

- **Todo endpoint exige sesión**: `JwtAuthGuard` es global
  ([auth.module.ts](apps/backend/src/modules/auth/auth.module.ts)). Se sale con `@Public()` y el
  usuario se obtiene con `@CurrentUser()`. `ThrottlerGuard` global: 100 req/min por IP.
- **Aislamiento por usuario manual y no negociable**: cada método de servicio recibe `userId` y
  filtra por él (`findFirst({ where: { id, userId } })`, nunca `findUnique`). No hay RLS.
- **Toda lectura del clóset pasa por `GarmentsService.list`**: aplica `ownership: 'OWNED'` por
  defecto en el servicio (no en el Zod), y eso impide que una candidata de compra entre en un look.
- **Validación sólo con Zod** (`ZodValidationPipe`), nada de class-validator. En una query todo
  llega como texto: usa `transform`, porque `z.coerce.boolean()` convierte `'false'` en `true`.
- **Env validado con Zod al arrancar** ([env.validation.ts](apps/backend/src/config/env.validation.ts)).
  Toda variable nueva se declara en el esquema **aunque se lea de `process.env`**: `ConfigModule`
  sólo propaga lo que devuelve el validador. Una variable escrita y vacía cuenta como no declarada
  y se borra también de `process.env`. En producción no arranca sin `COOKIE_SECURE=true`.
- **Auth**: JWT en cookies httpOnly `closet_access` (path `/`) y `closet_refresh` (path
  `/api/auth`); reutiliza las constantes de [jwt.guard.ts](apps/backend/src/modules/auth/jwt.guard.ts).
  Los refresh rotan por familia y reusar un `jti` revocado revoca la familia entera.
- **La sesión muere por inactividad en el servidor**: `SESSION_IDLE_TTL` es la única fuente de los
  TTL y los `maxAge` ([session-ttl.ts](apps/backend/src/modules/auth/session-ttl.ts)); el refresh
  vive la ventana y el access media. No añadas `JWT_*_TTL`.
- **El password viaja cifrado con RSA-OAEP**: todo endpoint que acepte password recibe
  `encryptedPassword`, nunca texto plano. `RSA_PRIVATE_KEY_B64` es obligatoria para arrancar.
- **Storage privado**: nada se sirve como carpeta estática. Los archivos se leen por
  `GET /api/media?key=...`, que exige sesión y que la key empiece por el id del usuario. Las keys
  (`userId/entityId/archivo.ext`) se validan en [media.ts](packages/shared-types/src/media.ts).
  `@fastify/static` está instalado **sólo** para Swagger UI.
- **Subida**: una foto por petición. `sharp` normaliza a WebP (≤1600 px + miniatura de 400),
  elimina el EXIF y deduce el formato del binario, no del `Content-Type`. Cada foto son dos filas
  `GarmentImage` (`ORIGINAL` y `THUMB`) con el mismo `sortOrder`.
- **Catálogo de tipos de prenda** ([seed.ts](apps/backend/prisma/seed.ts)): global e idempotente
  por `slug`; `appliesTo` ordena y sugiere, **nunca** excluye. Si añades tipos, corre `db:seed`.
- **IA**: toda llamada a un proveedor pasa por `AiJobsService.reserve()` (presupuesto +
  idempotencia) y el único que habla con OpenAI es
  [OpenAiClient](apps/backend/src/modules/ai/openai.client.ts). Un endpoint de IA nuevo lleva
  `@aiRateLimit()`; los precios van atados al id del modelo en
  [openai-pricing.ts](apps/backend/src/modules/ai/openai-pricing.ts), no en el entorno. Sin
  `OPENAI_API_KEY` el backend arranca y la IA responde 503.
- **Producción**: el backend sirve también la SPA (`SERVE_SPA=true`,
  [serve-spa.ts](apps/backend/src/common/serve-spa.ts)) porque el CSP declara
  `connect-src 'self'`. Las cabeceras salen de
  [security-headers.ts](apps/backend/src/common/security-headers.ts) vía helmet; la copia del
  `<meta>` en [index.html](apps/frontend/src/index.html) es para el dev server: **si cambias una
  directiva, cámbiala en los dos**. `TRUST_PROXY` y `HOST` son del despliegue.

### Frontend

- `provideZonelessChangeDetection()`, componentes standalone, signals y `OnPush` en todos lados.
  Rutas perezosas con `loadComponent` ([app.routes.ts](apps/frontend/src/app/app.routes.ts)):
  `login` y `registro` tras `guestGuard`, el resto bajo el shell tras `authGuard`.
- **Estado**: stores inyectables con signals, no NgRx. Signal privado `_x` expuesto con
  `.asReadonly()` / `computed()`. Lo persistente va a `localStorage`/`sessionStorage` bajo una
  clave `closetai:*`, siempre en try/catch.
- **Todo HTTP pasa por [ApiClient](apps/frontend/src/app/core/http/api.client.ts)**, nunca
  `HttpClient` directo. Las cookies van solas: no añadas cabeceras `Authorization`.
- **Nada de `window.alert` / `window.confirm`**: `NotificationService` y
  `await ConfirmService.ask(...)`.
- **Responsive**: [LayoutService](apps/frontend/src/app/core/layout/layout.service.ts) (móvil
  <640, tablet 640–1023, escritorio ≥1024) sólo cuando cambia la estructura; lo visual va en CSS.
  Nada de listeners de `window.resize`.
- **Color**: los tokens se declaran una vez en
  [\_colors.scss](apps/frontend/src/styles/_colors.scss). **Nunca un hex en un componente**:
  añade el token en `:root` y en `.dark`.
- **UI reutilizable** en [shared/ui/](apps/frontend/src/app/shared/ui/) con prefijo `closet-`;
  páginas y componentes de `core/` usan `app-`.
- **El service worker no cachea `/api` jamás** ([ngsw-config.json](apps/frontend/ngsw-config.json)
  no declara ningún `dataGroup`) y una versión nueva no se aplica sola: avisa y decide el usuario.
- `node-forge` se importa de forma **perezosa** en `PasswordCryptoService` (~250 kB): no lo
  conviertas en import estático.

## Convenciones de código

Aplican las reglas del CLAUDE.md personal (global) y, sobre ellas, éstas. Ante conflicto, mandan
las globales.

- **Nunca `any`**: `unknown` + narrowing. TS estricto con `noUncheckedIndexedAccess`.
- Zod de punta a punta vía `shared-types`.
- Miembros privados con prefijo `_` (incluidos los inyectados) y JSDoc en español en clases y
  métodos.
- Interfaces con prefijo `I` y campos en **inglés**; comentarios y textos de UI en **español**.
  Los tipos de `z.infer` no llevan prefijo.
- Constantes en camelCase, nunca SCREAMING_SNAKE_CASE. Sin números mágicos ni literales repetidos
  más de tres veces.
- Nombres descriptivos: nada de `e`, `r`, `v`, `tmp`. Los errores capturados se llaman `error`.
- Logs con formato `log.<nivel>('Clase > método - descripción', error?.message)`; en el backend,
  el `Logger` de Nest con ese mismo formato.
- `data-test` en todo componente nuevo: `[tipo]-[identificador]-[contenedor]`
  (`action-login-page`, `input-email-modal`).
- Sin `::ng-deep`, sin modificadores BEM `--`, ceros CSS sin unidad.

## Trampas conocidas

- **Fastify fijado a `4.28.1` exacta** (backend + `overrides` en
  [pnpm-workspace.yaml](pnpm-workspace.yaml)). Con dos copias, los tipos de `@fastify/cookie` no
  aplican y `app.register(...)` no compila: comprueba `pnpm why fastify`.
- **El backend de desarrollo arranca con `--use-system-ca`**: un antivirus que inspecciona HTTPS
  (Kaspersky) firma a ratos `api.openai.com` con su propio certificado. Sin esa opción, la IA falla
  con `SELF_SIGNED_CERT_IN_CHAIN`. Nunca se arregla desactivando la verificación TLS.
- **`shared-types` y `zod` van fuera del prebundle** (`prebundle.exclude` en
  [angular.json](apps/frontend/angular.json)): Vite no invalida su caché cuando cambia el contenido
  de un paquete del workspace, y servía el viejo incluso tras reiniciar. Se excluyen juntos: sin
  `zod`, su `require` se queda sin resolver en el navegador.
- **No registres un `setNotFoundHandler` propio**: Nest ya registra uno y el segundo tumba el
  arranque. Lo que haya que decidir sobre un 404 va en el filtro global de excepciones.
- `@fastify/static` va con `decorateReply: false`: Swagger UI monta su copia y decorar dos veces
  rompe el arranque en desarrollo.
- **Un script con `tsx` no puede levantar el `AppModule`** (esbuild no emite metadata de
  decoradores). Para probar el arranque: `pnpm --filter @closetai/backend build` y
  `node dist/main.js`.
- **TypeScript 6 ya no incluye `@types/*` solo**: el backend declara `types: ["node"]` y no hay que
  quitarlo aunque compile sin él.
- Windows sin Docker: PostgreSQL nativo. `DATABASE_URL` sale de `apps/backend/.env` (plantilla:
  [.env.example](apps/backend/.env.example)). Prisma: camelCase en TS, snake_case en la base vía
  `@map`/`@@map`.
- Un `input[type=number]` reactivo guarda un **número** o `null`, no una cadena: decláralo como
  `string | number | null` y normaliza; un `.trim()` directo revienta el guardado.
- Un `<select>` con opciones de un `@for` no puede fijar el valor con `[value]` en el select: se
  marca `[selected]` en la opción.
- La subida no muestra porcentaje: el backend `fetch` de `HttpClient` no emite progreso de subida.
- [serve-spa.ts](apps/backend/src/common/serve-spa.ts) reconoce **dos** patrones de hash (esbuild
  y los chunks de Angular 22). Si el build cambia de formato, los chunks pierden `immutable` en
  silencio.
- `lucide-angular` está deprecado (soporte declarado hasta Angular 21): funciona, pero
  `ng update` exige `--force`. Migrar a `@lucide/angular` es tarea pendiente, con otra API.
- El aviso "Module '@closetai/shared-types' … is not ESM" al construir el frontend es esperado.
- Cloudflare corta a los **100 s** (524). Sólo alcanza al render de calidad `high`, que suele
  guardarse y cobrarse igual: recarga la ficha antes de volver a pedirlo.
