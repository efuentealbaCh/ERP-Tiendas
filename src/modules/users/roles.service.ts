import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  getPostgresErrorCode,
  POSTGRES_ERROR_CODES,
} from '../../common/utils/postgres-error.util';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { Role } from './entities/role.entity';

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private readonly rolesRepository: Repository<Role>,
  ) {}

  async create(dto: CreateRoleDto): Promise<Role> {
    const role = this.rolesRepository.create(dto);
    return this.rolesRepository.save(role);
  }

  async findAll(): Promise<Role[]> {
    return this.rolesRepository.find();
  }

  async findById(id: string): Promise<Role | null> {
    return this.rolesRepository.findOneBy({ id });
  }

  /** Igual que `findById`, pero lanza 404 si no existe — usado por otros
   * módulos (ej. `UsersService`) para validar `role_id` antes de guardar. */
  async findOrFail(id: string): Promise<Role> {
    const role = await this.findById(id);
    if (!role) {
      throw new NotFoundException(`Rol ${id} no encontrado`);
    }
    return role;
  }

  async update(id: string, dto: UpdateRoleDto): Promise<Role> {
    const role = await this.findOrFail(id);
    Object.assign(role, dto);
    return this.rolesRepository.save(role);
  }

  /**
   * No hay borrado lógico para `roles` (a diferencia de `users`, que se
   * desactiva) — un rol sin usuarios asignados no tiene efecto en el
   * sistema, así que el borrado físico es seguro. Si tiene usuarios,
   * `ON DELETE RESTRICT` lo impide a nivel de BD; acá lo convertimos en un
   * 409 legible en vez de dejar pasar el error crudo de Postgres.
   */
  async remove(id: string): Promise<void> {
    const role = await this.findOrFail(id);
    try {
      await this.rolesRepository.remove(role);
    } catch (error) {
      if (
        getPostgresErrorCode(error) ===
        POSTGRES_ERROR_CODES.FOREIGN_KEY_VIOLATION
      ) {
        throw new ConflictException(
          `No se puede eliminar el rol ${id}: hay usuarios asignados a él`,
        );
      }
      throw error;
    }
  }
}
