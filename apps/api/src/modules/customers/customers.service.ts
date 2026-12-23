/** Consulta de clientes y su cuenta. Son del negocio, no de un local. */
import {
  PAGE_LIMIT_DEFAULT,
  type CustomerDetailDto,
  type CustomerRowDto,
  type CustomersQuery,
  type CustomersSummaryDto,
  type Page,
} from '@app/types';
import { nameKey, uuidSchema } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import { cursorPosition } from '../../http/cursor';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import {
  decodeCatalogCursor,
  encodeCatalogCursor,
} from '../catalog/catalog-cursor';
import { CustomersRepository, type CustomerRow } from './customers.repository';

const toDto = ({ sortKey: _, ...row }: CustomerRow): CustomerRowDto => row;

const customerNotFound = () =>
  apiError(404, 'CUSTOMER_NOT_FOUND', 'No encontramos a ese cliente.');

/** Con uno o dos dígitos casi cualquier teléfono calza. */
const PHONE_DIGITS_MIN = 3;

export class CustomersService extends Context.Service<CustomersService>()(
  '@app/api/CustomersService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const customers = new CustomersRepository();

      /** Falla con 400 `VALIDATION_FAILED` si el cursor no es válido. */
      const list = Effect.fn('CustomersService.list')(function* (
        { businessId }: BusinessContext,
        { cursor, limit = PAGE_LIMIT_DEFAULT, q, filter }: CustomersQuery,
      ): Effect.fn.Return<Page<CustomerRowDto>, ServiceError> {
        const after = yield* cursorPosition(cursor, decodeCatalogCursor);
        const digits = q?.replace(/[\s()+-]/g, '') ?? '';
        const rows = yield* db.runEffect(businessId, (tx) =>
          dbEffect(() =>
            customers.list(tx, businessId, {
              nameKey: q ? nameKey(q) || null : null,
              phone:
                /^\d+$/.test(digits) && digits.length >= PHONE_DIGITS_MIN
                  ? digits
                  : null,
              filter: filter ?? null,
              after,
              limit: limit + 1,
            }),
          ),
        );
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          items: page.map(toDto),
          nextCursor:
            rows.length > limit && last ? encodeCatalogCursor(last) : null,
        };
      });

      const summary = Effect.fn('CustomersService.summary')(function* ({
        businessId,
      }: BusinessContext): Effect.fn.Return<CustomersSummaryDto, ServiceError> {
        return yield* db.runEffect(businessId, (tx) =>
          dbEffect(() => customers.summary(tx, businessId)),
        );
      });

      /** Falla con 404 `CUSTOMER_NOT_FOUND`. */
      const get = Effect.fn('CustomersService.get')(function* (
        { businessId }: BusinessContext,
        customerId: string,
      ): Effect.fn.Return<CustomerDetailDto, ServiceError> {
        // Un id que no es un UUID no existe: nunca llega a la base.
        if (!uuidSchema.safeParse(customerId).success) {
          return yield* customerNotFound();
        }
        return yield* db.runEffect(businessId, (tx) =>
          Effect.gen(function* () {
            const row = yield* dbEffect(() =>
              customers.find(tx, businessId, customerId),
            );
            if (!row) return yield* customerNotFound();
            const movements = yield* dbEffect(() =>
              customers.movements(tx, businessId, customerId),
            );
            return { ...toDto(row), movements };
          }),
        );
      });

      return { list, summary, get };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
