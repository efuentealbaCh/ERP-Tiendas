import type { MemberDto, Role } from '@app/types';
import { describe, expect, it } from 'vitest';
import {
  canEditMember,
  canManageInvitation,
  canResetPin,
  describeStores,
} from './team';

const member = (
  roles: Role[],
  storeIds: string[] = [],
  isSelf = false,
): MemberDto => ({
  membershipId: 'm',
  userId: 'u',
  name: 'N',
  email: 'n@b.cl',
  roles,
  storeIds,
  active: true,
  revision: 1,
  isSelf,
  pins: [],
});
const actor = (role: Role, storeIds: string[] = [], acting = false) => ({
  roles: [role],
  storeIds,
  acting,
});
const owner = actor('owner');
const manager = actor('manager');
const limited = actor('manager', ['s1']);

describe('canEditMember', () => {
  it('nadie cambia su propia membresía', () => {
    expect(canEditMember(owner, member(['owner'], [], true))).toBe(false);
  });

  it('solo un dueño cambia a un dueño', () => {
    expect(canEditMember(owner, member(['owner']))).toBe(true);
    expect(canEditMember(manager, member(['owner']))).toBe(false);
    expect(canEditMember(manager, member(['cashier']))).toBe(true);
  });

  it('quien está limitado solo cambia a quien no sale de sus locales', () => {
    const cashier = (stores: string[]) => member(['cashier'], stores);
    expect(canEditMember(limited, cashier(['s1']))).toBe(true);
    expect(canEditMember(limited, cashier(['s1', 's2']))).toBe(false);
    expect(canEditMember(limited, cashier([]))).toBe(false);
  });

  it('sin permiso de gestión no cambia a nadie', () => {
    expect(canEditMember(actor('cashier'), member(['stock']))).toBe(false);
  });
});

describe('canResetPin', () => {
  it('un administrador no restablece el PIN de un dueño', () => {
    expect(canResetPin(manager, member(['owner']))).toBe(false);
    expect(canResetPin(owner, member(['owner']))).toBe(true);
    expect(canResetPin(limited, member(['cashier']))).toBe(true);
    expect(canResetPin(actor('stock'), member(['cashier']))).toBe(false);
  });
});

describe('canManageInvitation', () => {
  it('solo un dueño gestiona la invitación de un dueño', () => {
    expect(canManageInvitation(manager, { roles: ['owner'] })).toBe(false);
    expect(canManageInvitation(owner, { roles: ['owner'] })).toBe(true);
    expect(canManageInvitation(manager, { roles: ['stock'] })).toBe(true);
  });
});

describe('con un cajero activo', () => {
  // También si el cajero es el dueño: el PIN no reemplaza la clave.
  const cashierOwner = actor('owner', ['s1'], true);

  it('no ofrece cambiar a nadie', () => {
    expect(canEditMember(cashierOwner, member(['cashier'], ['s1']))).toBe(
      false,
    );
  });

  it('no ofrece restablecer un PIN', () => {
    expect(canResetPin(cashierOwner, member(['cashier'], ['s1']))).toBe(false);
  });

  it('no ofrece reenviar ni revocar invitaciones', () => {
    expect(canManageInvitation(cashierOwner, { roles: ['cashier'] })).toBe(
      false,
    );
  });
});

describe('describeStores', () => {
  const stores = [
    { id: 's1', name: 'Centro' },
    { id: 's2', name: 'Norte' },
  ];

  it('sin locales asignados son todos', () => {
    expect(describeStores([], stores)).toBe('Todos');
  });

  it('nombra los que se conocen y cuenta los demás', () => {
    expect(describeStores(['s2', 's1'], stores)).toBe('Norte, Centro');
    expect(describeStores(['s1', 'z'], stores)).toBe('Centro y 1 más');
    expect(describeStores(['z', 'y'], stores)).toBe('2 locales');
  });
});
