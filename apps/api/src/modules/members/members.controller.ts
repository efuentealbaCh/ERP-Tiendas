/**
 * Rutas del equipo, los PIN y el cambio de cajero (diseño de la fase 1, sección
 * 9.3). El PIN viaja solo en el cuerpo.
 */
import {
  setPinRequestSchema,
  switchCashierRequestSchema,
  updateMemberRequestSchema,
} from '@app/utils';
import { businessOf, type Route } from '../../http/routes';
import { parseBody } from '../../http/validate';
import type { MembersService } from './members.service';
import type { PinsService } from './pins.service';

const BASE = '/businesses/:businessId/members' as const;
const STORE = '/businesses/:businessId/stores/:storeId' as const;
const MANAGE = { action: 'members.manage' } as const;
/** Cambiar algo exige la cuenta, no un cajero con PIN (D5). */
const CHANGE = { ...MANAGE, account: true } as const;
/** Cualquier miembro, también con un cajero activo que ya no sirve. */
const SWITCH = { store: true, cashierSwitch: true } as const;

export function memberRoutes(
  members: MembersService,
  pins: PinsService,
): Route[] {
  return [
    {
      method: 'get',
      path: BASE,
      policy: { business: CHANGE },
      handler: async (_request, response, context) => {
        response.status(200).json(await members.list(businessOf(context)));
      },
    },
    {
      method: 'patch',
      path: `${BASE}/:membershipId`,
      policy: { business: CHANGE },
      handler: async (request, response, context) => {
        const body = parseBody(updateMemberRequestSchema, request.body);
        response
          .status(200)
          .json(
            await members.update(
              businessOf(context),
              String(request.params.membershipId),
              body,
              context.requestId,
            ),
          );
      },
    },
    {
      method: 'put',
      path: `${STORE}/pin`,
      policy: { business: { store: true, account: true }, limit: 'pin' },
      handler: async (request, response, context) => {
        const body = parseBody(setPinRequestSchema, request.body);
        await pins.setOwn(businessOf(context), body, context.requestId);
        response.status(204).end();
      },
    },
    {
      method: 'delete',
      path: `${STORE}/members/:membershipId/pin`,
      policy: { business: { ...CHANGE, store: true } },
      handler: async (request, response, context) => {
        await pins.reset(
          businessOf(context),
          String(request.params.membershipId),
          context.requestId,
        );
        response.status(204).end();
      },
    },
    {
      method: 'get',
      path: `${STORE}/cashiers`,
      policy: { business: SWITCH },
      handler: async (_request, response, context) => {
        response.status(200).json(await pins.candidates(businessOf(context)));
      },
    },
    {
      method: 'post',
      path: `${STORE}/cashier`,
      policy: { business: SWITCH, limit: 'cashier' },
      handler: async (request, response, context) => {
        const body = parseBody(switchCashierRequestSchema, request.body);
        response
          .status(200)
          .json(
            await pins.switchCashier(
              businessOf(context),
              body,
              context.requestId,
            ),
          );
      },
    },
  ];
}
