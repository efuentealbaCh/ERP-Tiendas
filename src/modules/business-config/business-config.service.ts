import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  getPostgresErrorCode,
  POSTGRES_ERROR_CODES,
} from '../../common/utils/postgres-error.util';
import { UpdateBusinessModuleDto } from './dto/update-business-module.dto';
import { UpdateBusinessProfileDto } from './dto/update-business-profile.dto';
import { BusinessModule } from './entities/business-module.entity';
import { BusinessProfile } from './entities/business-profile.entity';

/**
 * Fuente de verdad de los feature flags de `business_modules` y de la
 * marca del negocio (`business_profile`). Consumido por `ModuleEnabledGuard`
 * (common/guards) para bloquear rutas de módulos de vertical deshabilitados,
 * y por el futuro `AdminController` para administrar ambos.
 */
@Injectable()
export class BusinessConfigService {
  constructor(
    @InjectRepository(BusinessModule)
    private readonly businessModulesRepository: Repository<BusinessModule>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepository: Repository<BusinessProfile>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Indica si un módulo está habilitado. Si el `moduleKey` no existe
   * todavía en la tabla, se considera deshabilitado por defecto (fail-closed).
   */
  async isModuleEnabled(moduleKey: string): Promise<boolean> {
    const record = await this.businessModulesRepository.findOneBy({
      moduleKey,
    });
    return record?.enabled ?? false;
  }

  async findAllModules(): Promise<BusinessModule[]> {
    return this.businessModulesRepository.find();
  }

  /**
   * Upsert por `moduleKey`: si el módulo nunca se tocó antes, no existe
   * fila para él todavía. A diferencia de `updateProfile`, acá SÍ hay una
   * clave única de negocio (`module_key`, `unique: true` en la entidad),
   * así que `.upsert()` puede resolverlo en una sola sentencia atómica
   * (`INSERT ... ON CONFLICT (module_key) DO UPDATE`) — sin el
   * "leer y después decidir" que abre una ventana de carrera entre dos
   * requests concurrentes tocando el mismo módulo.
   */
  async setModuleEnabled(
    moduleKey: string,
    dto: UpdateBusinessModuleDto,
  ): Promise<BusinessModule> {
    await this.businessModulesRepository.upsert(
      { moduleKey, enabled: dto.enabled },
      ['moduleKey'],
    );
    return this.businessModulesRepository.findOneByOrFail({ moduleKey });
  }

  /**
   * `business_profile` es singleton: como mucho una fila en toda la
   * tabla, sin filtro por id porque no hay "el id correcto" — hay a lo
   * sumo uno solo. `NULL` si nadie configuró la marca todavía.
   */
  async getProfile(): Promise<BusinessProfile | null> {
    return this.businessProfileRepository.findOne({ where: {} });
  }

  /**
   * Upsert de la fila única: actualiza si ya existe, crea la primera vez.
   *
   * A diferencia de `setModuleEnabled`, acá no hay ninguna clave única
   * para que `.upsert()` resuelva la concurrencia solo — podría no
   * existir ni una fila todavía, así que no hay nada que lockear a nivel
   * de fila. Se serializa contra la tabla completa dentro de una
   * transacción (regla de negocio 2 del CLAUDE.md: operaciones críticas
   * de varios pasos van con `QueryRunner`) — aceptable acá porque es
   * configuración tocada rara vez por un admin, no un endpoint de alto
   * tráfico.
   */
  async updateProfile(dto: UpdateBusinessProfileDto): Promise<BusinessProfile> {
    return this.dataSource.transaction(async (manager) => {
      // Nombre de tabla derivado del metadata de la entidad en vez de
      // hardcodeado — no queda desincronizado si @Entity('business_profile')
      // cambia de nombre algún día.
      const tableName =
        manager.getRepository(BusinessProfile).metadata.tableName;

      try {
        // NOWAIT: si otra request ya tiene el lock, falla al instante en
        // vez de colgar esta request indefinidamente esperando el turno.
        await manager.query(
          `LOCK TABLE "${tableName}" IN EXCLUSIVE MODE NOWAIT`,
        );
      } catch (error) {
        if (
          getPostgresErrorCode(error) ===
          POSTGRES_ERROR_CODES.LOCK_NOT_AVAILABLE
        ) {
          throw new ConflictException(
            'La configuración del negocio está siendo editada en este momento. Reintentá en unos segundos.',
          );
        }
        throw error;
      }

      const existing = await manager.findOne(BusinessProfile, { where: {} });

      if (existing) {
        // `UpdateBusinessProfileDto` es una clase con campos declarados
        // directamente (no vía `PartialType`, a diferencia del resto de los
        // DTOs de update del proyecto) — TypeScript inicializa cada campo
        // opcional no enviado como propiedad propia `undefined`, no como
        // ausente. `Object.assign(existing, dto)` a secas copiaría esos
        // `undefined` sobre los valores ya cargados desde la BD, dejando el
        // objeto en memoria (y por lo tanto la respuesta HTTP) con campos
        // "vaciados" que en la fila real de Postgres siguen intactos (TypeORM
        // ignora columnas `undefined` al armar el UPDATE) — una respuesta
        // que miente sobre el estado real. Filtrar antes de asignar evita
        // ese desfase entre lo persistido y lo devuelto al cliente.
        const definedFields = Object.fromEntries(
          Object.entries(dto).filter(([, value]) => value !== undefined),
        );
        Object.assign(existing, definedFields);
        return manager.save(existing);
      }

      // businessName es NOT NULL en la entidad, pero opcional en el DTO
      // (para no exigirlo de nuevo en cada edición parcial) — así que
      // esta validación solo aplica en la primera configuración, cuando
      // todavía no hay nada guardado.
      if (!dto.businessName) {
        throw new BadRequestException(
          'businessName es obligatorio la primera vez que se configura la marca del negocio.',
        );
      }

      const created = manager.create(BusinessProfile, dto);
      return manager.save(created);
    });
  }
}
