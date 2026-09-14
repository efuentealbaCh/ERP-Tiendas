import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { Role } from './entities/role.entity';
import { RolesService } from './roles.service';
import { UsersService } from './users.service';

type MockRepository<T extends object = object> = {
  [K in keyof Repository<T>]?: jest.Mock;
};

function createMockRepository<T extends object>(): MockRepository<T> {
  return {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    remove: jest.fn(),
  };
}

function makeUniqueViolation(): QueryFailedError {
  const error = new QueryFailedError(
    'INSERT INTO users',
    [],
    new Error('unique violation'),
  );
  (error as QueryFailedError & { code?: string }).code = '23505';
  return error;
}

function makeForeignKeyViolation(): QueryFailedError {
  const error = new QueryFailedError(
    'DELETE FROM users',
    [],
    new Error('fk violation'),
  );
  (error as QueryFailedError & { code?: string }).code = '23503';
  return error;
}

describe('UsersService', () => {
  let service: UsersService;
  let repository: MockRepository<User>;
  let rolesService: { findOrFail: jest.Mock };

  const role = { id: 'role-1', name: 'Cajero', description: null } as Role;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: createMockRepository<User>(),
        },
        { provide: RolesService, useValue: { findOrFail: jest.fn() } },
      ],
    }).compile();

    service = module.get(UsersService);
    repository = module.get(getRepositoryToken(User));
    rolesService = module.get(RolesService);
  });

  describe('create', () => {
    it('valida que el rol exista antes de crear', async () => {
      rolesService.findOrFail.mockResolvedValue(role);
      repository.create!.mockImplementation((data: Partial<User>) => data);
      repository.save!.mockImplementation((data: Partial<User>) =>
        Promise.resolve({ id: 'user-1', ...data } as User),
      );

      await service.create({
        username: 'cajero1',
        password: 'Passw0rd',
        roleId: role.id,
      });

      expect(rolesService.findOrFail).toHaveBeenCalledWith(role.id);
    });

    it('hashea el password con bcrypt antes de guardar (nunca texto plano)', async () => {
      rolesService.findOrFail.mockResolvedValue(role);
      repository.create!.mockImplementation((data: Partial<User>) => data);
      repository.save!.mockImplementation((data: Partial<User>) =>
        Promise.resolve({ id: 'user-1', ...data } as User),
      );

      await service.create({
        username: 'cajero1',
        password: 'Passw0rd',
        roleId: role.id,
      });

      const [savedData] = repository.create!.mock.calls[0] as [Partial<User>];
      expect(savedData.passwordHash).not.toBe('Passw0rd');
      await expect(
        bcrypt.compare('Passw0rd', savedData.passwordHash as string),
      ).resolves.toBe(true);
    });

    it('traduce una violación de username único a ConflictException', async () => {
      rolesService.findOrFail.mockResolvedValue(role);
      repository.create!.mockImplementation((data: Partial<User>) => data);
      repository.save!.mockRejectedValue(makeUniqueViolation());

      await expect(
        service.create({
          username: 'cajero1',
          password: 'Passw0rd',
          roleId: role.id,
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('findOrFail', () => {
    it('lanza NotFoundException si el usuario no existe', async () => {
      repository.findOne!.mockResolvedValue(null);

      await expect(service.findOrFail('missing')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('no reescribe el hash si no se envía password nuevo', async () => {
      const existing = {
        id: 'user-1',
        username: 'cajero1',
        passwordHash: 'hash-original',
        roleId: role.id,
        active: true,
      } as User;
      repository.findOne!.mockResolvedValue(existing);
      repository.save!.mockImplementation((data: User) =>
        Promise.resolve(data),
      );

      const result = await service.update('user-1', { active: false });

      expect(result.passwordHash).toBe('hash-original');
      expect(result.active).toBe(false);
    });

    it('re-hashea el password cuando se envía uno nuevo', async () => {
      const existing = {
        id: 'user-1',
        username: 'cajero1',
        passwordHash: 'hash-original',
        roleId: role.id,
        active: true,
      } as User;
      repository.findOne!.mockResolvedValue(existing);
      repository.save!.mockImplementation((data: User) =>
        Promise.resolve(data),
      );

      const result = await service.update('user-1', {
        password: 'NuevaClave1',
      });

      expect(result.passwordHash).not.toBe('hash-original');
      await expect(
        bcrypt.compare('NuevaClave1', result.passwordHash),
      ).resolves.toBe(true);
    });
  });

  describe('remove', () => {
    it('desactiva al usuario en vez de borrarlo físicamente', async () => {
      const existing = {
        id: 'user-1',
        username: 'cajero1',
        passwordHash: 'hash',
        roleId: role.id,
        active: true,
      } as User;
      repository.findOne!.mockResolvedValue(existing);
      repository.save!.mockImplementation((data: User) =>
        Promise.resolve(data),
      );

      await service.remove('user-1');

      expect(repository.save).toHaveBeenCalledWith(
        expect.objectContaining({ active: false }),
      );
    });
  });

  describe('hardDelete', () => {
    it('rechaza si el usuario intenta eliminarse a sí mismo, sin siquiera buscarlo', async () => {
      await expect(service.hardDelete('user-1', 'user-1')).rejects.toThrow(
        ConflictException,
      );
      expect(repository.findOne).not.toHaveBeenCalled();
    });

    it('borra la fila de verdad cuando no hay historial asociado', async () => {
      const existing = {
        id: 'user-1',
        username: 'cajero1',
        passwordHash: 'hash',
        roleId: role.id,
        active: true,
      } as User;
      repository.findOne!.mockResolvedValue(existing);
      repository.remove!.mockResolvedValue(existing);

      await service.hardDelete('user-1', 'admin-id');

      expect(repository.remove).toHaveBeenCalledWith(existing);
    });

    it('traduce una violación de FK a ConflictException (tiene historial asociado)', async () => {
      const existing = {
        id: 'user-1',
        username: 'cajero1',
        passwordHash: 'hash',
        roleId: role.id,
        active: true,
      } as User;
      repository.findOne!.mockResolvedValue(existing);
      repository.remove!.mockRejectedValue(makeForeignKeyViolation());

      await expect(service.hardDelete('user-1', 'admin-id')).rejects.toThrow(
        ConflictException,
      );
    });
  });
});
