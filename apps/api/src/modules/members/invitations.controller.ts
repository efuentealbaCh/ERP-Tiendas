/**
 * Rutas de invitaciones (diseño de la fase 1, secciones 9.1 y 9.3): las del
 * negocio y las públicas, que usa quien recibe el enlace. El token viaja solo en
 * el cuerpo, nunca en la URL.
 */
import {
  acceptInvitationRequestSchema,
  createInvitationRequestSchema,
  invitationPreviewRequestSchema,
} from '@app/utils';
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import { setSessionCookies } from '../auth/cookies';
import type { InvitationAcceptanceService } from './invitation-acceptance.service';
import type { InvitationsService } from './invitations.service';

const BASE = '/businesses/:businessId/invitations' as const;
const MANAGE = { action: 'members.manage' } as const;
/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { ...MANAGE, account: true } as const;

export function invitationRoutes(
  invitations: InvitationsService,
  acceptance: InvitationAcceptanceService,
): Route[] {
  return [
    {
      method: 'get',
      path: BASE,
      policy: { business: CHANGE },
      handler: async (_request, response, context) => {
        response.status(200).json(await invitations.list(businessOf(context)));
      },
    },
    {
      method: 'post',
      path: BASE,
      policy: { business: CHANGE, limit: 'invitations' },
      handler: async (request, response, context) => {
        const body = parseBody(createInvitationRequestSchema, request.body);
        response
          .status(201)
          .json(
            await invitations.create(
              businessOf(context),
              body,
              context.requestId,
            ),
          );
      },
    },
    {
      method: 'post',
      path: `${BASE}/:invitationId/resend`,
      policy: { business: CHANGE, limit: 'invitations' },
      handler: async (request, response, context) => {
        response
          .status(200)
          .json(
            await invitations.resend(
              businessOf(context),
              String(request.params.invitationId),
              context.requestId,
            ),
          );
      },
    },
    {
      method: 'post',
      path: `${BASE}/:invitationId/revoke`,
      policy: { business: CHANGE },
      handler: async (request, response, context) => {
        await invitations.revoke(
          businessOf(context),
          String(request.params.invitationId),
          context.requestId,
        );
        response.status(204).end();
      },
    },
    {
      method: 'post',
      path: '/auth/invitations/preview',
      policy: { public: true, limit: 'token' },
      handler: async (request, response) => {
        const { token } = parseBody(
          invitationPreviewRequestSchema,
          request.body,
        );
        response.status(200).json(await acceptance.preview(token));
      },
    },
    {
      method: 'post',
      path: '/auth/invitations/accept',
      policy: { public: true, limit: 'token' },
      handler: async (request, response, { requestId }) => {
        const body = parseBody(acceptInvitationRequestSchema, request.body);
        const { me, session } = await acceptance.accept(body, requestId);
        setSessionCookies(response, session);
        response.status(200).json(me);
      },
    },
  ];
}
