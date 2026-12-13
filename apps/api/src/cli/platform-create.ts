/**
 * `pnpm platform:create <email>`: hace operador de la plataforma a esa persona.
 * En la imagen de la api: `node dist/cli/platform-create.js <email>`.
 */
import { Effect } from 'effect';
import { parseArgs } from 'node:util';
import { parseEmail } from '../http/email';
import { OperatorsService } from '../modules/platform/operators.service';
import { describeDelivery, print, runCommand, UsageError } from './run-command';

runCommand({
  usage: 'pnpm platform:create <email>',
  parse(args) {
    const [value, ...extra] = readArguments(args);
    const email = value === undefined ? null : parseEmail(value);
    if (!email || extra.length > 0) {
      throw new UsageError('Indica un solo correo válido.');
    }
    return email;
  },
  run: Effect.fnUntraced(function* (email: string) {
    const operators = yield* OperatorsService;
    const { userId, granted, delivery } = yield* operators.grant(email);
    print(
      granted
        ? `Operador creado (usuario ${userId}).`
        : `Esa persona ya era operador (usuario ${userId}).`,
    );
    print(
      delivery
        ? `${describeDelivery(delivery)} Con él activa su cuenta antes de 24 h.`
        : 'La cuenta ya tiene clave: puede ingresar con ella.',
    );
    if (delivery === 'not_queued') {
      print('Vuelve a ejecutar el comando para enviar otro enlace.');
    }
  }),
});

/** @throws {UsageError} Si trae una opción desconocida. */
function readArguments(args: string[]): string[] {
  try {
    return parseArgs({ args, allowPositionals: true, options: {} }).positionals;
  } catch {
    throw new UsageError('No se admiten opciones.');
  }
}
