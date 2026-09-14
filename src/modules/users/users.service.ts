import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import {
  getPostgresErrorCode,
  POSTGRES_ERROR_CODES,
} from '../../common/utils/postgres-error.util';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';
import { RolesService } from './roles.service';

// Costo de bcrypt: 12 rounds es el piso recomendado actual (OWASP) para
// password hashing — balance razonable entre seguridad y latencia de login
// en el hardware modesto donde probablemente corra este ERP.
const BCRYPT_SALT_ROUNDS = 12;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
    private readonly rolesService: RolesService,
  ) {}

  async create(dto: CreateUserDto): Promise<User> {
    // La validación de FK (round-trip a BD) y el hash de bcrypt (~100-300ms
    // de CPU/thread-pool a costo 12) son independientes entre sí — correrlos
    // en paralelo evita pagar la suma de ambos tiempos en cada alta.
    const [, passwordHash] = await Promise.all([
      this.rolesService.findOrFail(dto.roleId),
      bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS),
    ]);
    const user = this.usersRepository.create({
      username: dto.username,
      roleId: dto.roleId,
      passwordHash,
    });
    try {
      return await this.usersRepository.save(user);
    } catch (error) {
      throw this.translateUniqueViolation(error, dto.username);
    }
  }

  async findAll(): Promise<User[]> {
    return this.usersRepository.find({ relations: ['role'] });
  }

  async findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id }, relations: ['role'] });
  }

  /** Igual que `findById`, pero lanza 404 si no existe. */
  async findOrFail(id: string): Promise<User> {
    const user = await this.findById(id);
    if (!user) {
      throw new NotFoundException(`Usuario ${id} no encontrado`);
    }
    return user;
  }

  /**
   * Usado por el futuro módulo `auth` para el login — a diferencia de
   * `findById`/`findAll`, acá sí se necesita `passwordHash` explícitamente
   * (la entidad lo trae igual pese a `@Exclude`, ese decorador solo actúa
   * en la serialización de la respuesta HTTP, no en la query).
   */
  async findByUsername(username: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { username },
      relations: ['role'],
    });
  }

  async update(id: string, dto: UpdateUserDto): Promise<User> {
    // Igual que en `create`: las tres operaciones no dependen entre sí
    // (buscar el usuario a editar, validar el nuevo rol si cambia, y
    // re-hashear el password si cambia), así que corren en paralelo en vez
    // de pagar la suma de cada round-trip/hash de forma secuencial.
    const [user, , passwordHash] = await Promise.all([
      this.findOrFail(id),
      dto.roleId
        ? this.rolesService.findOrFail(dto.roleId)
        : Promise.resolve(undefined),
      dto.password
        ? bcrypt.hash(dto.password, BCRYPT_SALT_ROUNDS)
        : Promise.resolve(undefined),
    ]);

    Object.assign(user, {
      ...(dto.username !== undefined && { username: dto.username }),
      ...(dto.roleId !== undefined && { roleId: dto.roleId }),
      ...(dto.active !== undefined && { active: dto.active }),
      ...(passwordHash !== undefined && { passwordHash }),
    });

    try {
      return await this.usersRepository.save(user);
    } catch (error) {
      throw this.translateUniqueViolation(error, dto.username);
    }
  }

  /**
   * Borrado lógico (el "eliminar" de uso normal): desactiva en vez de
   * borrar la fila, porque `users.id` queda referenciado desde
   * prácticamente todo el sistema (ventas, movimientos de caja, auditoría)
   * una vez que esos módulos existan — borrar de verdad rompería esa
   * trazabilidad. Le impide loguearse, pero conserva el historial de todo
   * lo que hizo mientras estuvo activo. Ver `hardDelete` para el borrado
   * físico real, reservado para cuentas sin historial (ej. de prueba).
   */
  async remove(id: string): Promise<void> {
    const user = await this.findOrFail(id);
    user.active = false;
    await this.usersRepository.save(user);
  }

  /**
   * Borrado físico real — a diferencia de `remove()`, esto sí ejecuta un
   * DELETE de verdad. Solo tiene sentido para cuentas que nunca generaron
   * historial: si `user_id` está referenciado desde alguna tabla con
   * `ON DELETE RESTRICT` (ventas, movimientos de caja, auditoría, etc.),
   * Postgres rechaza el borrado y acá se traduce a un 409 legible en vez
   * de dejar pasar el error crudo — mismo patrón que `RolesService.remove`.
   *
   * @param currentUserId quien pide el borrado (`@CurrentUser()` en el
   *   controller) — nunca se puede auto-eliminar, para no dejar a nadie
   *   sin forma de loguearse por accidente ni durante la propia sesión.
   */
  async hardDelete(id: string, currentUserId: string): Promise<void> {
    if (id === currentUserId) {
      throw new ConflictException('No podés eliminar tu propia cuenta.');
    }

    const user = await this.findOrFail(id);
    try {
      await this.usersRepository.remove(user);
    } catch (error) {
      if (
        getPostgresErrorCode(error) ===
        POSTGRES_ERROR_CODES.FOREIGN_KEY_VIOLATION
      ) {
        throw new ConflictException(
          `No se puede eliminar el usuario ${id} de forma permanente: tiene historial asociado ` +
            '(ventas, movimientos de caja, auditoría, etc.). Desactivalo en su lugar.',
        );
      }
      throw error;
    }
  }

  private translateUniqueViolation(error: unknown, username?: string): unknown {
    if (getPostgresErrorCode(error) === POSTGRES_ERROR_CODES.UNIQUE_VIOLATION) {
      return new ConflictException(
        `El nombre de usuario "${username}" ya está en uso`,
      );
    }
    return error;
  }
}
