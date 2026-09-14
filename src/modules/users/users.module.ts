import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Role } from './entities/role.entity';
import { User } from './entities/user.entity';
import { RolesController } from './roles.controller';
import { RolesService } from './roles.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Role])],
  controllers: [RolesController, UsersController],
  // No hay módulo `roles/` propio (ver JSDoc de la entidad `Role`): su
  // service/controller viven acá porque su ciclo de vida está acoplado a
  // `users`. `RolesService` se exporta porque `sales`/`sale-returns` la
  // necesitarán más adelante para validar "rol habilitado para autorizar
  // descuentos" (regla 13 de CLAUDE.md).
  providers: [UsersService, RolesService],
  exports: [UsersService, RolesService],
})
export class UsersModule {}
