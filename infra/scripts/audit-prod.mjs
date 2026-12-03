// Auditoría de las dependencias de producción (`pnpm audit:prod` y trabajo
// `audit` de CI). Envía la lista de paquetes y versiones al registro de npm.
//
// Sale con 0 si no hay avisos que bloqueen, 1 si los hay y 2 si no se pudo
// comprobar (registro caído, respuesta rara o excepciones mal escritas). Nunca
// aprueba lo que no pudo revisar.
//
// El filtro se hace aquí y no con `--audit-level` ni `auditConfig` de pnpm: los
// ignorados de pnpm no se imprimen ni vencen, y `pnpm audit --ignore` los
// escribe en `pnpm-workspace.yaml`. Solo usa Node, sin `node_modules`.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Severidades que no rompen la construcción; cualquier otra, también una desconocida, sí. */
const TOLERATED = new Set(['info', 'low']);
const BLOCKING = ['moderate', 'high', 'critical'];
/** Plazo máximo de una excepción: obliga a volver a mirar el aviso. */
export const MAX_IGNORE_DAYS = 90;
const IGNORE_FIELDS = ['id', 'package', 'reason', 'reviewedBy', 'expiresOn'];
const DAY_MS = 86_400_000;

/** La auditoría no se pudo completar: no dice nada sobre las dependencias. */
export class AuditUnavailableError extends Error {}

/**
 * Valida el contenido de `infra/audit-ignore.json`.
 * @param {unknown} entries Lista de excepciones.
 * @param {string} today Día actual (`AAAA-MM-DD`, UTC).
 * @returns {{active: object[], expired: object[]}} Excepciones vigentes y vencidas.
 * @throws {AuditUnavailableError} Si falta un campo, la fecha no existe o el plazo es muy largo.
 */
export function parseIgnores(entries, today) {
  if (!Array.isArray(entries))
    throw new AuditUnavailableError('The ignore file must be a list.');
  const active = [];
  const expired = [];
  for (const entry of entries) {
    for (const field of IGNORE_FIELDS) {
      if (typeof entry?.[field] !== 'string' || entry[field].trim() === '') {
        throw new AuditUnavailableError(
          `Every ignore needs "${field}": ${JSON.stringify(entry)}`,
        );
      }
    }
    const expires = new Date(`${entry.expiresOn}T00:00:00Z`);
    if (
      Number.isNaN(expires.getTime()) ||
      !expires.toISOString().startsWith(entry.expiresOn)
    ) {
      throw new AuditUnavailableError(
        `"expiresOn" must be a real day (YYYY-MM-DD): ${entry.id}`,
      );
    }
    const days =
      (expires.getTime() - Date.parse(`${today}T00:00:00Z`)) / DAY_MS;
    if (days > MAX_IGNORE_DAYS) {
      throw new AuditUnavailableError(
        `"expiresOn" of ${entry.id} is more than ${MAX_IGNORE_DAYS} days away.`,
      );
    }
    // El día de vencimiento todavía vale.
    (days < 0 ? expired : active).push(entry);
  }
  return { active, expired };
}

/**
 * Interpreta la salida de `pnpm audit --json`.
 * @param {string} output Salida estándar de pnpm.
 * @returns {object[]} Avisos informados.
 * @throws {AuditUnavailableError} Si no es un informe completo.
 */
export function parseReport(output) {
  let report;
  try {
    report = JSON.parse(output);
  } catch {
    throw new AuditUnavailableError('pnpm did not return a JSON report.');
  }
  const counts = report?.metadata?.vulnerabilities;
  if (
    !counts ||
    typeof report.advisories !== 'object' ||
    report.advisories === null
  ) {
    throw new AuditUnavailableError(
      'pnpm returned JSON that is not an audit report.',
    );
  }
  const advisories = Object.values(report.advisories);
  // `auditConfig` quita avisos de la lista, pero no de los totales.
  for (const severity of BLOCKING) {
    const listed = advisories.filter(
      (advisory) => advisory.severity === severity,
    ).length;
    if ((counts[severity] ?? 0) > listed) {
      throw new AuditUnavailableError(
        `pnpm hid ${severity} advisories. Remove "auditConfig" from the pnpm settings and use infra/audit-ignore.json.`,
      );
    }
  }
  return advisories;
}

/**
 * Separa los avisos que bloquean de los exceptuados y los tolerados.
 * Una excepción vale solo para ese aviso en ese paquete.
 * @param {object[]} advisories Avisos del informe.
 * @param {object[]} ignores Excepciones vigentes.
 * @returns {{blocking: object[], ignored: {advisory: object, ignore: object}[], tolerated: object[], unused: object[]}}
 */
export function classify(advisories, ignores) {
  const blocking = [];
  const ignored = [];
  const tolerated = [];
  const used = new Set();
  for (const advisory of advisories) {
    const ignore = ignores.find(
      (entry) =>
        entry.id === advisory.github_advisory_id &&
        entry.package === advisory.module_name,
    );
    if (ignore) {
      used.add(ignore);
      ignored.push({ advisory, ignore });
    } else if (TOLERATED.has(advisory.severity)) {
      tolerated.push(advisory);
    } else {
      blocking.push(advisory);
    }
  }
  return {
    blocking,
    ignored,
    tolerated,
    unused: ignores.filter((entry) => !used.has(entry)),
  };
}

const print = (line) => process.stdout.write(`${line}\n`);

/** En GitHub Actions, la línea queda además como anotación de la ejecución. */
const annotate = (kind, message) =>
  print(
    process.env.GITHUB_ACTIONS
      ? `::${kind}::${message}`
      : `${kind.toUpperCase()}: ${message}`,
  );

const describe = (advisory) =>
  `${advisory.severity} ${advisory.module_name} ${advisory.vulnerable_versions} ` +
  `(patched: ${advisory.patched_versions}) ${advisory.github_advisory_id} ${advisory.url}`;

/** @returns {number} Código de salida. */
function main() {
  const today = new Date().toISOString().slice(0, 10);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  let ignores;
  try {
    const file = readFileSync(
      new URL('../audit-ignore.json', import.meta.url),
      'utf8',
    );
    ignores = parseIgnores(JSON.parse(file), today);
  } catch (error) {
    annotate('error', `Invalid infra/audit-ignore.json. ${error.message}`);
    return 2;
  }

  // Texto fijo y con shell: en Windows `pnpm` puede ser un `.cmd`.
  const run = spawnSync('pnpm audit --prod --json', {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 64 * 1024 * 1024,
  });

  let advisories;
  try {
    advisories = parseReport(run.stdout ?? '');
  } catch (error) {
    process.stderr.write(run.stderr ?? '');
    if (run.error) process.stderr.write(`${run.error.message}\n`);
    annotate(
      'error',
      `Dependency audit could NOT run: ${error.message} This is not a vulnerability finding. ` +
        'If pnpm reported a network or registry error above, run it again later.',
    );
    return 2;
  }

  const { blocking, ignored, tolerated, unused } = classify(
    advisories,
    ignores.active,
  );
  for (const { advisory, ignore } of ignored) {
    annotate(
      'warning',
      `Ignored until ${ignore.expiresOn} (reviewed by ${ignore.reviewedBy}: ${ignore.reason}): ${describe(advisory)}`,
    );
  }
  for (const entry of ignores.expired) {
    annotate(
      'warning',
      `Expired ignore ${entry.id} (${entry.expiresOn}): review it or remove it.`,
    );
  }
  for (const entry of unused) {
    annotate(
      'warning',
      `Unused ignore ${entry.id} for ${entry.package}: remove it.`,
    );
  }
  for (const advisory of tolerated)
    print(`Not blocking: ${describe(advisory)}`);
  for (const advisory of blocking) annotate('error', describe(advisory));

  if (blocking.length > 0) {
    print(
      `${blocking.length} production advisories block the build. See "Auditoría de dependencias" in CONTRIBUTING.md.`,
    );
    return 1;
  }
  print(
    'No production advisories of moderate severity or higher, apart from the ignores listed.',
  );
  return 0;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = main();
}
