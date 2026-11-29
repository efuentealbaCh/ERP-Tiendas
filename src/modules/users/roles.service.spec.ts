import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { Role } from './entities/role.entity';
import { RolesService } from './roles.service';

type MockRepository<T extends object = object> = {
  [K in keyof Repository<T>]?: jest.Mock;
};

function createMockRepository<T extends object>(): MockRepository<T> {
  return {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    findOneBy: jest.fn(),
    remove: jest.fn(),
  };
}

/**
 * Construye un `QueryFailedError` con el `code` que TypeORM/pg adjuntan en
 * runtime — el constructor real no lo acepta como parámetro, así que se
 * simula igual que lo haría el driver.
 */
function makeForeignKeyViolation(): QueryFailedError {
  const error = new QueryFailedError(
    'DELETE FROM roles',
    [],
    new Error('fk violation'),
  );
  (error as QueryFailedError & { code?: string }).code = '23503';
  return error;
}

describe('RolesService', () => {
  let service: RolesService;
  let repository: MockRepository<Role>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RolesService,
        {
          provide: getRepositoryToken(Role),
          useValue: createMockRepository<Role>(),
        },
      ],
    }).compile();

    service = module.get(RolesService);
    repository = module.get(getRepositoryToken(Role));
  });

  it('crea un rol', async () => {
    const dto = { name: 'Gerente', description: 'Autoriza descuentos' };
    const entity = { id: 'role-1', ...dto } as Role;
    repository.create!.mockReturnValue(entity);
    repository.save!.mockResolvedValue(entity);

    const result = await service.create(dto);

    expect(repository.create).toHaveBeenCalledWith(dto);
    expect(repository.save).toHaveBeenCalledWith(entity);
    expect(result).toBe(entity);
  });

  it('findOrFail lanza NotFoundException si el rol no existe', async () => {
    repository.findOneBy!.mockResolvedValue(null);

    await expect(service.findOrFail('missing')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('findOrFail devuelve el rol si existe', async () => {
    const entity = { id: 'role-1', name: 'Cajero', description: null } as Role;
    repository.findOneBy!.mockResolvedValue(entity);

    await expect(service.findOrFail('role-1')).resolves.toBe(entity);
  });

  it('remove traduce una violación de FK a ConflictException', async () => {
    const entity = { id: 'role-1', name: 'Gerente', description: null } as Role;
    repository.findOneBy!.mockResolvedValue(entity);
    repository.remove!.mockRejectedValue(makeForeignKeyViolation());

    await expect(service.remove('role-1')).rejects.toThrow(ConflictException);
  });

  it('remove elimina el rol cuando no tiene usuarios asignados', async () => {
    const entity = { id: 'role-1', name: 'Cajero', description: null } as Role;
    repository.findOneBy!.mockResolvedValue(entity);
    repository.remove!.mockResolvedValue(entity);

    await service.remove('role-1');

    expect(repository.remove).toHaveBeenCalledWith(entity);
  });
});
