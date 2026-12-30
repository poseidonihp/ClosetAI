import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { GarmentPattern, PatternScale, PrismaClient, type Garment } from '@prisma/client';
import { z } from 'zod';

/** Prendas lisas que la visión v4 guardó con un estampado que no tienen. */
const plainGarments = [
  { id: 'a11c2c10-a7fd-4a84-a84e-d852ad69f464', name: 'Camisa formal negra de manga larga' },
  { id: '9c3542d5-622d-47d4-9726-f902e12425f2', name: 'Chaqueta acolchada negra con capucha' },
  { id: '65e7cb22-062f-4a11-9fe5-fd69af72af54', name: 'Chaqueta de jean negra' },
  { id: '8eb8c8b7-5635-4e42-8fd1-bdff59cf9061', name: 'Camisa casual de manga larga color marfil' },
] as const;

const patternField = 'pattern';
const patternScaleField = 'patternScale';
/** Carpeta ignorada por git donde quedan los valores anteriores. */
const backupDirectory = resolve(__dirname, '../../../logs');
const usageMessage = [
  'Uso, desde la raíz del repositorio:',
  '  Ajustar:  pnpm --filter @closetai/backend exec tsx scripts/fix-plain-garments.ts --email <correo>',
  '  Deshacer: pnpm --filter @closetai/backend exec tsx scripts/fix-plain-garments.ts --undo <archivo>',
].join('\n');

const BackupSchema = z.array(
  z.object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    name: z.string(),
    pattern: z.nativeEnum(GarmentPattern),
    patternScale: z.nativeEnum(PatternScale),
    manualFields: z.array(z.string()),
  }),
);
type Backup = z.infer<typeof BackupSchema>;

const prisma = new PrismaClient();

/**
 * Escribe una línea del informe.
 * @param {string} line - Texto a mostrar.
 * @returns {void}
 */
function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

/**
 * Busca la prenda por id y, si no está, por nombre cuando no hay duda.
 * @param {readonly Garment[]} closet - Prendas de la cuenta.
 * @param {(typeof plainGarments)[number]} target - Prenda que se quiere corregir.
 * @returns {Garment | null}
 */
function findTarget(
  closet: readonly Garment[],
  target: (typeof plainGarments)[number],
): Garment | null {
  const sameName = closet.filter(garment => garment.name === target.name);
  const onlyByName = sameName.length === 1 ? sameName[0] : null;
  return closet.find(garment => garment.id === target.id) ?? onlyByName ?? null;
}

/**
 * Motivo por el que la prenda no se toca, o null si hay que corregirla.
 * @param {Garment | null} garment - Prenda encontrada en la cuenta.
 * @returns {string | null}
 */
function skipReason(garment: Garment | null): string | null {
  if (garment === null) {
    return 'no está en esta cuenta';
  }
  if (garment.pattern === GarmentPattern.SOLID) {
    return 'ya está como lisa';
  }
  return garment.manualFields.includes(patternField)
    ? `su estampado (${garment.pattern}) se corrigió a mano y se respeta`
    : null;
}

/**
 * Guarda los valores actuales para poder deshacer el ajuste.
 * @param {readonly Garment[]} garments - Prendas que se van a corregir.
 * @returns {string}
 */
function saveBackup(garments: readonly Garment[]): string {
  const backup: Backup = garments.map(garment => ({
    id: garment.id,
    userId: garment.userId,
    name: garment.name,
    pattern: garment.pattern,
    patternScale: garment.patternScale,
    manualFields: garment.manualFields,
  }));
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = join(backupDirectory, `fix-plain-garments-${timestamp}.json`);
  mkdirSync(backupDirectory, { recursive: true });
  writeFileSync(file, JSON.stringify(backup, null, 2));
  return file;
}

/**
 * Atributos marcados como manuales tras el ajuste, igual que al editar en la app.
 * @param {Garment} garment - Prenda antes del ajuste.
 * @returns {string[]}
 */
function manualFieldsAfter(garment: Garment): string[] {
  const touched =
    garment.patternScale === PatternScale.NONE ? [patternField] : [patternField, patternScaleField];
  return [...new Set([...garment.manualFields, ...touched])];
}

/**
 * Corrige a «liso» las prendas de la cuenta que siguen con el estampado falso.
 * @param {string} email - Correo de la cuenta dueña de las prendas.
 * @returns {Promise<void>}
 */
async function applyFix(email: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user) {
    throw new Error('No existe ninguna cuenta con ese correo. No se tocó nada.');
  }

  const closet = await prisma.garment.findMany({
    where: { userId: user.id, ownership: 'OWNED' },
  });
  const pending: Garment[] = [];
  for (const target of plainGarments) {
    const garment = findTarget(closet, target);
    const reason = skipReason(garment);
    if (garment !== null && reason === null) {
      pending.push(garment);
    } else {
      print(`= ${target.name}: ${reason}`);
    }
  }
  if (pending.length === 0) {
    print('No hay nada que ajustar.');
    return;
  }

  const file = saveBackup(pending);
  // El estampado va en el filtro: si alguien lo cambió entretanto, se cancela todo.
  await prisma.$transaction(
    pending.map(garment =>
      prisma.garment.update({
        where: { id: garment.id, userId: user.id, pattern: garment.pattern },
        data: {
          pattern: GarmentPattern.SOLID,
          patternScale: PatternScale.NONE,
          manualFields: manualFieldsAfter(garment),
        },
      }),
    ),
  );
  pending.forEach(garment => print(`+ ${garment.name}: ${garment.pattern} -> SOLID`));
  print(`Ajustadas: ${pending.length}. Valores anteriores en: ${file}`);
}

/**
 * Devuelve a las prendas los valores que tenían antes del ajuste.
 * @param {string} file - Archivo que dejó el ajuste.
 * @returns {Promise<void>}
 */
async function undoFix(file: string): Promise<void> {
  const backup = BackupSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  for (const previous of backup) {
    const current = await prisma.garment.findFirst({
      where: { id: previous.id, userId: previous.userId, pattern: GarmentPattern.SOLID },
    });
    if (current === null) {
      print(`= ${previous.name}: ya no está como la dejó el ajuste, no se toca`);
    } else {
      const addedByFix = [patternField, patternScaleField].filter(
        field => !previous.manualFields.includes(field),
      );
      await prisma.garment.update({
        where: { id: current.id },
        data: {
          pattern: previous.pattern,
          patternScale: previous.patternScale,
          manualFields: current.manualFields.filter(field => !addedByFix.includes(field)),
        },
      });
      print(`- ${previous.name}: SOLID -> ${previous.pattern}`);
    }
  }
}

/**
 * Lee los argumentos y decide si se ajusta o se deshace.
 * @returns {Promise<void>}
 */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, undo: { type: 'string' } },
  });
  if (values.undo && !values.email) {
    return undoFix(values.undo);
  }
  if (values.email && !values.undo) {
    return applyFix(values.email);
  }
  throw new Error(usageMessage);
}

main()
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
