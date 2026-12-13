/**
 * Rutas del operador bajo `/api/platform` (diseño de la fase 1, sección 9.2).
 * Para quien no es operador no existen (404).
 */
import {
  changeBusinessStatusRequestSchema,
  createBusinessRequestSchema,
  inviteOwnerRequestSchema,
  platformBusinessQuerySchema,
} from '@app/utils';
import { Effect } from 'effect';
import type { RequestContext, Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import { unauthenticated } from '../auth/auth.service';
import type { PlatformService } from './platform.service';

const BASE = '/platform/businesses' as const;
const POLICY = { platform: true } as const;

/** El operador, que el control de acceso ya comprobó. */
function operatorOf({ session }: RequestContext): string {
  if (!session) throw unauthenticated();
  return session.userId;
}

export function platformRoutes(platform: PlatformService['Service']): Route[] {
  const statusRoute = (change: 'suspend' | 'reactivate'): Route => ({
    method: 'post',
    path: `${BASE}/:businessId/${change}`,
    policy: POLICY,
    handler: (request, response, context) =>
      Effect.gen(function* () {
        // `reactivate` admite una solicitud sin cuerpo.
        const { reason } = yield* parseBodyEffect(
          changeBusinessStatusRequestSchema,
          request.body ?? {},
        );
        response
          .status(200)
          .json(
            yield* platform.changeStatus(
              operatorOf(context),
              String(request.params.businessId),
              change,
              reason,
              context.requestId,
            ),
          );
      }),
  });

  return [
    {
      method: 'get',
      path: BASE,
      policy: POLICY,
      handler: (request, response) =>
        Effect.gen(function* () {
          // La cadena de consulta se valida como cualquier otra entrada.
          const query = yield* parseBodyEffect(platformBusinessQuerySchema, {
            ...request.query,
          });
          response.status(200).json(yield* platform.list(query));
        }),
    },
    {
      method: 'post',
      path: BASE,
      policy: POLICY,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            createBusinessRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* platform.createBusiness(
                operatorOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'get',
      path: `${BASE}/:businessId`,
      policy: POLICY,
      handler: (request, response) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(yield* platform.get(String(request.params.businessId)));
        }),
    },
    statusRoute('suspend'),
    statusRoute('reactivate'),
    {
      method: 'post',
      path: `${BASE}/:businessId/owner-invitations`,
      policy: POLICY,
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const { email } = yield* parseBodyEffect(
            inviteOwnerRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* platform.inviteOwner(
                operatorOf(context),
                String(request.params.businessId),
                email,
                context.requestId,
              ),
            );
        }),
    },
  ];
}
