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
import type { RequestContext, Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import { unauthenticated } from '../auth/auth.service';
import type { PlatformService } from './platform.service';

const BASE = '/platform/businesses' as const;
const POLICY = { platform: true } as const;

/** El operador, que el control de acceso ya comprobó. */
function operatorOf({ session }: RequestContext): string {
  if (!session) throw unauthenticated();
  return session.userId;
}

export function platformRoutes(platform: PlatformService): Route[] {
  const statusRoute = (change: 'suspend' | 'reactivate'): Route => ({
    method: 'post',
    path: `${BASE}/:businessId/${change}`,
    policy: POLICY,
    handler: async (request, response, context) => {
      // `reactivate` admite una solicitud sin cuerpo.
      const { reason } = parseBody(
        changeBusinessStatusRequestSchema,
        request.body ?? {},
      );
      response
        .status(200)
        .json(
          await platform.changeStatus(
            operatorOf(context),
            String(request.params.businessId),
            change,
            reason,
            context.requestId,
          ),
        );
    },
  });

  return [
    {
      method: 'get',
      path: BASE,
      policy: POLICY,
      handler: async (request, response) => {
        // La cadena de consulta se valida como cualquier otra entrada.
        const query = parseBody(platformBusinessQuerySchema, {
          ...request.query,
        });
        response.status(200).json(await platform.list(query));
      },
    },
    {
      method: 'post',
      path: BASE,
      policy: POLICY,
      handler: async (request, response, context) => {
        const body = parseBody(createBusinessRequestSchema, request.body);
        response
          .status(201)
          .json(
            await platform.createBusiness(
              operatorOf(context),
              body,
              context.requestId,
            ),
          );
      },
    },
    {
      method: 'get',
      path: `${BASE}/:businessId`,
      policy: POLICY,
      handler: async (request, response) => {
        response
          .status(200)
          .json(await platform.get(String(request.params.businessId)));
      },
    },
    statusRoute('suspend'),
    statusRoute('reactivate'),
    {
      method: 'post',
      path: `${BASE}/:businessId/owner-invitations`,
      policy: POLICY,
      handler: async (request, response, context) => {
        const { email } = parseBody(inviteOwnerRequestSchema, request.body);
        response
          .status(201)
          .json(
            await platform.inviteOwner(
              operatorOf(context),
              String(request.params.businessId),
              email,
              context.requestId,
            ),
          );
      },
    },
  ];
}
