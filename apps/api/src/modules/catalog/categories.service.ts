/**
 * Categorías del catálogo (diseño de la fase 2, secciones 8, 9 y 11). Las
 * escrituras corren con el negocio bloqueado (`BusinessAccessService.write`).
 */
import type {
  AuditAction,
  CategoryDto,
  CreateCategoryRequest,
  UpdateCategoryRequest,
} from '@app/types';
import { nameKey } from '@app/utils';
import { Context, Effect, Layer } from 'effect';
import { apiError } from '../../http/api-error';
import type { BusinessContext } from '../../http/routes';
import { TenantDbService } from '../../infra/context';
import { dbEffect, onUniqueViolation } from '../../infra/database/errors';
import type { ServiceError } from '../../infra/effect';
import { AuditService, memberActor } from '../audit/audit.service';
import { BusinessAccessService } from '../businesses/business-access.service';
import { CategoryRepository } from './category.repository';
import { categoryNotFound, isUuid, requireCatalogManager } from './errors';

const savingName = onUniqueViolation(
  'categories_business_id_name_key_key',
  () =>
    apiError(
      409,
      'CATEGORY_NAME_TAKEN',
      'Ya existe una categoría con ese nombre.',
    ),
);

function updateAction(before: CategoryDto, after: CategoryDto): AuditAction {
  if (before.active === after.active) return 'category.updated';
  return after.active ? 'category.reactivated' : 'category.deactivated';
}

export class CategoriesService extends Context.Service<CategoriesService>()(
  '@app/api/CategoriesService',
  {
    make: Effect.gen(function* () {
      const db = yield* TenantDbService;
      const access = yield* BusinessAccessService;
      const audit = yield* AuditService;
      const categories = new CategoryRepository();

      /** Activas e inactivas: la pantalla decide qué mostrar. */
      const list = Effect.fn('CategoriesService.list')(function* (
        actor: BusinessContext,
      ): Effect.fn.Return<CategoryDto[], ServiceError> {
        return yield* db.runEffect(actor.businessId, (tx) =>
          dbEffect(() => categories.list(tx, actor.businessId)),
        );
      });

      /** Falla con 403 `FORBIDDEN_ROLE` o 409 `CATEGORY_NAME_TAKEN`. */
      const create = Effect.fn('CategoriesService.create')(function* (
        actor: BusinessContext,
        request: CreateCategoryRequest,
        requestId: string,
      ): Effect.fn.Return<CategoryDto, ServiceError> {
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            yield* requireCatalogManager(current);
            const category = yield* dbEffect(() =>
              categories.insert(tx, current.businessId, {
                name: request.name,
                nameKey: nameKey(request.name),
              }),
            ).pipe(savingName);
            yield* audit.record(tx, {
              businessId: current.businessId,
              actor: memberActor(current),
              action: 'category.created',
              entity: 'category',
              entityId: category.id,
              after: { ...category },
              requestId,
            });
            return category;
          }),
        );
      });

      /**
       * Desactivarla conserva sus ítems (D13). Falla con 403 `FORBIDDEN_ROLE`,
       * 404 `CATEGORY_NOT_FOUND`, 409 `CATEGORY_CHANGED` o `CATEGORY_NAME_TAKEN`.
       */
      const update = Effect.fn('CategoriesService.update')(function* (
        actor: BusinessContext,
        categoryId: string,
        changes: UpdateCategoryRequest,
        requestId: string,
      ): Effect.fn.Return<CategoryDto, ServiceError> {
        if (!isUuid(categoryId)) return yield* categoryNotFound();
        return yield* access.write(actor, (tx, current) =>
          Effect.gen(function* () {
            yield* requireCatalogManager(current);
            const { businessId } = current;
            const category = yield* dbEffect(() =>
              categories.find(tx, businessId, categoryId),
            );
            if (!category) return yield* categoryNotFound();
            const changed = apiError(
              409,
              'CATEGORY_CHANGED',
              'Otra persona cambió esta categoría. Vuelve a cargarla.',
              { currentRevision: category.revision },
            );
            if (category.revision !== changes.revision) return yield* changed;

            const name = changes.name ?? category.name;
            const active = changes.active ?? category.active;
            if (name === category.name && active === category.active) {
              return category;
            }
            const updated = yield* dbEffect(() =>
              categories.update(tx, businessId, categoryId, {
                name,
                nameKey: nameKey(name),
                active,
                revision: category.revision,
              }),
            ).pipe(savingName);
            if (!updated) return yield* changed;
            yield* audit.record(tx, {
              businessId,
              actor: memberActor(current),
              action: updateAction(category, updated),
              entity: 'category',
              entityId: categoryId,
              before: { ...category },
              after: { ...updated },
              requestId,
            });
            return updated;
          }),
        );
      });

      return { list, create, update };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
