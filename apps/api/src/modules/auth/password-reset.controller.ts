/** Rutas de recuperación y activación (diseño de la fase 1, sección 9.1). */
import {
  passwordResetConfirmRequestSchema,
  passwordResetPreviewRequestSchema,
  passwordResetRequestSchema,
} from '@app/utils';
import type { Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import type { PasswordResetService } from './password-reset.service';

export function passwordResetRoutes(reset: PasswordResetService): Route[] {
  return [
    {
      method: 'post',
      path: '/auth/password-reset/request',
      policy: { public: true, limit: 'reset' },
      handler: async (request, response, { requestId }) => {
        const { email } = parseBody(passwordResetRequestSchema, request.body);
        // Se responde antes de buscar la cuenta: siempre igual y a la vez.
        response.status(202).end();
        await reset.request(email, requestId);
      },
    },
    {
      method: 'post',
      path: '/auth/password-reset/preview',
      policy: { public: true, limit: 'token' },
      handler: async (request, response) => {
        const { token } = parseBody(
          passwordResetPreviewRequestSchema,
          request.body,
        );
        response.status(200).json(await reset.preview(token));
      },
    },
    {
      method: 'post',
      path: '/auth/password-reset/confirm',
      policy: { public: true, limit: 'token' },
      handler: async (request, response, { requestId }) => {
        const body = parseBody(passwordResetConfirmRequestSchema, request.body);
        await reset.confirm(body, requestId);
        response.status(204).end();
      },
    },
  ];
}
