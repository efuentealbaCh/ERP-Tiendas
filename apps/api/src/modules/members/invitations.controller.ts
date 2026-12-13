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
import { fromNodeHeaders } from 'better-auth/node';
import { Effect } from 'effect';
import { businessOf, type Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { InvitationAcceptanceService } from './invitation-acceptance.service';
import type { InvitationsService } from './invitations.service';

const BASE = '/businesses/:businessId/invitations' as const;
const MANAGE = { action: 'members.manage' } as const;
/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { ...MANAGE, account: true } as const;

export function invitationRoutes(
  invitations: InvitationsService['Service'],
  acceptance: InvitationAcceptanceService['Service'],
): Route[] {
  return [
    {
      method: 'get',
      path: BASE,
      policy: { business: CHANGE },
      handler: (_request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(yield* invitations.list(businessOf(context)));
        }),
    },
    {
      method: 'post',
      path: BASE,
      policy: { business: CHANGE, limit: 'invitations' },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            createInvitationRequestSchema,
            request.body,
          );
          response
            .status(201)
            .json(
              yield* invitations.create(
                businessOf(context),
                body,
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'post',
      path: `${BASE}/:invitationId/resend`,
      policy: { business: CHANGE, limit: 'invitations' },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          response
            .status(200)
            .json(
              yield* invitations.resend(
                businessOf(context),
                String(request.params.invitationId),
                context.requestId,
              ),
            );
        }),
    },
    {
      method: 'post',
      path: `${BASE}/:invitationId/revoke`,
      policy: { business: CHANGE },
      handler: (request, response, context) =>
        Effect.gen(function* () {
          yield* invitations.revoke(
            businessOf(context),
            String(request.params.invitationId),
            context.requestId,
          );
          response.status(204).end();
        }),
    },
    {
      method: 'post',
      path: '/auth/invitations/preview',
      policy: { public: true, limit: 'token' },
      handler: (request, response) =>
        Effect.gen(function* () {
          const { token } = yield* parseBodyEffect(
            invitationPreviewRequestSchema,
            request.body,
          );
          response.status(200).json(yield* acceptance.preview(token));
        }),
    },
    {
      method: 'post',
      path: '/auth/invitations/accept',
      policy: { public: true, limit: 'token' },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            acceptInvitationRequestSchema,
            request.body,
          );
          const { me, cookies } = yield* acceptance.accept(
            body,
            fromNodeHeaders(request.headers),
            requestId,
          );
          for (const cookie of cookies) response.append('Set-Cookie', cookie);
          response.status(200).json(me);
        }),
    },
  ];
}
