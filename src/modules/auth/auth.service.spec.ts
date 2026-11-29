import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { Role } from '../users/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { RefreshToken } from './entities/refresh-token.entity';

type MockRepository<T extends object = object> = {
  [K in keyof Repository<T>]?: jest.Mock;
};

function createMockRepository<T extends object>(): MockRepository<T> {
  return {
    create: jest.fn(),
    save: jest.fn(),
    findOne: jest.fn(),
    findOneBy: jest.fn(),
    update: jest.fn(),
  };
}

const role = { id: 'role-1', name: 'Cajero', description: null } as Role;

async function makeUser(
  password: string,
  overrides: Partial<User> = {},
): Promise<User> {
  const passwordHash = await bcrypt.hash(password, 4); // rounds bajos: más rápido en tests
  const user: User = {
    id: 'user-1',
    username: 'cajero1',
    passwordHash,
    roleId: role.id,
    role,
    createdAt: new Date(),
    active: true,
    ...overrides,
  };
  return user;
}

describe('AuthService', () => {
  let service: AuthService;
  let refreshTokensRepository: MockRepository<RefreshToken>;
  let usersService: { findByUsername: jest.Mock };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: getRepositoryToken(RefreshToken),
          useValue: createMockRepository<RefreshToken>(),
        },
        { provide: UsersService, useValue: { findByUsername: jest.fn() } },
        {
          provide: JwtService,
          useValue: { sign: jest.fn().mockReturnValue('signed.jwt.token') },
        },
        {
          provide: ConfigService,
          useValue: { get: jest.fn().mockReturnValue(7) },
        },
      ],
    }).compile();

    service = module.get(AuthService);
    refreshTokensRepository = module.get(getRepositoryToken(RefreshToken));
    usersService = module.get(UsersService);

    refreshTokensRepository.create!.mockImplementation(
      (data: Partial<RefreshToken>) => data,
    );
    refreshTokensRepository.save!.mockImplementation(
      (data: Partial<RefreshToken>) =>
        Promise.resolve({ id: 'refresh-token-1', ...data } as RefreshToken),
    );
  });

  describe('login', () => {
    it('rechaza con mensaje genérico si el usuario no existe', async () => {
      usersService.findByUsername.mockResolvedValue(null);

      await expect(service.login('nadie', 'cualquiera')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con el mismo mensaje genérico si el usuario está inactivo', async () => {
      const user = await makeUser('Passw0rd', { active: false });
      usersService.findByUsername.mockResolvedValue(user);

      await expect(service.login('cajero1', 'Passw0rd')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rechaza con el mismo mensaje genérico si el password es incorrecto', async () => {
      const user = await makeUser('Passw0rd');
      usersService.findByUsername.mockResolvedValue(user);

      await expect(service.login('cajero1', 'incorrecta')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('devuelve tokens y persiste el refresh token hasheado (nunca en texto plano)', async () => {
      const user = await makeUser('Passw0rd');
      usersService.findByUsername.mockResolvedValue(user);

      const result = await service.login('cajero1', 'Passw0rd');

      expect(result.accessToken).toBe('signed.jwt.token');
      expect(result.refreshToken).toHaveLength(128); // 64 bytes en hex
      const [savedEntity] = refreshTokensRepository.save!.mock.calls[0] as [
        RefreshToken,
      ];
      expect(savedEntity.tokenHash).not.toBe(result.refreshToken);
    });
  });

  describe('refresh', () => {
    it('rechaza si el token no existe', async () => {
      refreshTokensRepository.findOne!.mockResolvedValue(null);

      await expect(service.refresh('token-inexistente')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('rota el token: revoca el usado y emite uno nuevo', async () => {
      const user = await makeUser('Passw0rd');
      const record = {
        id: 'rt-1',
        userId: user.id,
        user,
        tokenHash: 'hash-actual',
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: null,
        replacedByTokenId: null,
      } as RefreshToken;
      refreshTokensRepository.findOne!.mockResolvedValue(record);

      const result = await service.refresh('token-valido');

      expect(result.refreshToken).toHaveLength(128);
      // `save` se llama dos veces (el nuevo token dentro de
      // `issueRefreshToken`, y el registro viejo ya revocado) — se busca
      // la llamada con el registro viejo (`id: 'rt-1'`) explícitamente en
      // vez de asumir un índice fijo.
      const saveCalls = refreshTokensRepository.save!.mock.calls as [
        RefreshToken,
      ][];
      const [revokedRecord] = saveCalls.find(([arg]) => arg.id === 'rt-1')!;
      expect(revokedRecord.revokedAt).toBeInstanceOf(Date);
      expect(revokedRecord.replacedByTokenId).toBe('refresh-token-1');
    });

    it('rechaza si el token ya expiró', async () => {
      const user = await makeUser('Passw0rd');
      const record = {
        id: 'rt-1',
        userId: user.id,
        user,
        tokenHash: 'hash-actual',
        expiresAt: new Date(Date.now() - 1000),
        revokedAt: null,
      } as RefreshToken;
      refreshTokensRepository.findOne!.mockResolvedValue(record);

      await expect(service.refresh('token-expirado')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('detecta reuso (token ya revocado) y revoca todas las sesiones del usuario', async () => {
      const user = await makeUser('Passw0rd');
      const record = {
        id: 'rt-1',
        userId: user.id,
        user,
        tokenHash: 'hash-actual',
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date(), // ya fue usado antes — señal de robo
      } as RefreshToken;
      refreshTokensRepository.findOne!.mockResolvedValue(record);

      await expect(service.refresh('token-reusado')).rejects.toThrow(
        UnauthorizedException,
      );

      const [updateFilter, updateData] = refreshTokensRepository.update!.mock
        .calls[0] as [
        { userId: string; revokedAt: unknown },
        { revokedAt: Date },
      ];
      expect(updateFilter.userId).toBe(user.id);
      expect(updateData.revokedAt).toBeInstanceOf(Date);
    });
  });

  describe('logout', () => {
    it('marca el refresh token como revocado', async () => {
      await service.logout('cualquier-token');

      const [updateFilter, updateData] = refreshTokensRepository.update!.mock
        .calls[0] as [
        { tokenHash: string; revokedAt: unknown },
        { revokedAt: Date },
      ];
      expect(typeof updateFilter.tokenHash).toBe('string');
      expect(updateData.revokedAt).toBeInstanceOf(Date);
    });
  });
});
