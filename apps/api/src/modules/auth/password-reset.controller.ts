/** Rutas de recuperación y activación (diseño de la fase 1, sección 9.1). */
import {
  passwordResetConfirmRequestSchema,
  passwordResetPreviewRequestSchema,
  passwordResetRequestSchema,
} from '@app/utils';
import { Effect } from 'effect';
import type { Route } from '../../http/routes';
import { parseBodyEffect } from '../../http/validate';
import type { PasswordResetService } from './password-reset.service';

export function passwordResetRoutes(
  reset: PasswordResetService['Service'],
): Route[] {
  return [
    {
      method: 'post',
      path: '/auth/password-reset/request',
      policy: { public: true, limit: 'reset' },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          const { email } = yield* parseBodyEffect(
            passwordResetRequestSchema,
            request.body,
          );
          // Se responde antes de buscar la cuenta: siempre igual y a la vez.
          response.status(202).end();
          yield* reset.request(email, requestId);
        }),
    },
    {
      method: 'post',
      path: '/auth/password-reset/preview',
      policy: { public: true, limit: 'token' },
      handler: (request, response) =>
        Effect.gen(function* () {
          const { token } = yield* parseBodyEffect(
            passwordResetPreviewRequestSchema,
            request.body,
          );
          response.status(200).json(yield* reset.preview(token));
        }),
    },
    {
      method: 'post',
      path: '/auth/password-reset/confirm',
      policy: { public: true, limit: 'token' },
      handler: (request, response, { requestId }) =>
        Effect.gen(function* () {
          const body = yield* parseBodyEffect(
            passwordResetConfirmRequestSchema,
            request.body,
          );
          yield* reset.confirm(body, requestId);
          response.status(204).end();
        }),
    },
  ];
}
