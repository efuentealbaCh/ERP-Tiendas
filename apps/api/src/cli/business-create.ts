/**
 * `pnpm business:create <name> <owner-email> [--operator <email>]`: crea un
 * negocio e invita a su dueño. En la imagen de la api:
 * `node dist/cli/business-create.js <name> <owner-email> [--operator <email>]`.
 */
import { cleanLine } from '@app/utils';
import { parseArgs } from 'node:util';
import { parseEmail } from '../http/email';
import { describeDelivery, print, runCommand, UsageError } from './run-command';

const MAX_NAME = 100;

runCommand({
  usage: 'pnpm business:create <name> <owner-email> [--operator <email>]',
  parse(args) {
    const { positionals, values } = readArguments(args);
    const [rawName, rawEmail, ...extra] = positionals;
    if (rawName === undefined || rawEmail === undefined || extra.length > 0) {
      throw new UsageError('Indica el nombre (entre comillas) y el correo.');
    }
    const name = cleanLine(rawName);
    if (name.length === 0 || name.length > MAX_NAME) {
      throw new UsageError(`El nombre lleva de 1 a ${MAX_NAME} caracteres.`);
    }
    const ownerEmail = parseEmail(rawEmail);
    if (!ownerEmail) throw new UsageError('El correo del dueño no es válido.');
    let operator: string | null = null;
    if (values.operator !== undefined) {
      operator = parseEmail(values.operator);
      if (!operator) {
        throw new UsageError('El correo de --operator no es válido.');
      }
    }
    return { name, ownerEmail, operator };
  },
  async run({ operators, platform }, { name, ownerEmail, operator }) {
    const operatorId = await operators.resolve(operator);
    const { business, delivery } = await platform.createBusiness(
      operatorId,
      { name, ownerEmail },
      null,
    );
    print(`Negocio creado (${business.id}).`);
    print(`${describeDelivery(delivery)} La invitación vence en 24 h.`);
    if (delivery === 'not_queued') {
      print(
        'No repitas el comando (crearía otro negocio): vuelve a invitar al ' +
          'dueño desde la plataforma.',
      );
    }
  },
});

/** @throws {UsageError} Si trae una opción desconocida o sin valor. */
function readArguments(args: string[]) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: { operator: { type: 'string' } },
    });
  } catch {
    throw new UsageError('Las opciones no son válidas.');
  }
}
