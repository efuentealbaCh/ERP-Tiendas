import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ADMIN_ROLE_NAME } from '../../common/constants/roles.constant';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireRole } from '../../common/decorators/require-role.decorator';
import { AuthGuard } from '../../common/guards/auth.guard';
import { RoleGuard } from '../../common/guards/role.guard';
import { AccessTokenPayload } from '../auth/types/access-token-payload.interface';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UsersService } from './users.service';

// Gestión de usuarios/roles: requiere sesión de empleado + rol
// "Administrador" (ver módulo `auth`, regla 21 de CLAUDE.md) — es la
// superficie más sensible del sistema (alguien podría auto-asignarse un
// rol con más permisos si quedara abierta a cualquier usuario logueado).
// El seed inicial (`SeedAdminUser` migration) crea el primer usuario
// ("admin"/"ChangeMe123", cambiar en el primer login) — sin eso, con este
// guard puesto, no habría forma de crear ningún usuario.
@ApiTags('users')
@Controller('users')
@UseGuards(AuthGuard, RoleGuard)
@RequireRole(ADMIN_ROLE_NAME)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  create(@Body() dto: CreateUserDto) {
    return this.usersService.create(dto);
  }

  @Get()
  findAll() {
    return this.usersService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOrFail(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() dto: UpdateUserDto) {
    return this.usersService.update(id, dto);
  }

  // No es un DELETE físico — desactiva al usuario (ver `UsersService.remove`).
  // Se mantiene el verbo/status HTTP de un borrado porque semánticamente,
  // desde afuera, es la acción de "eliminar" un usuario.
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }

  // Ruta separada y explícita (no un query param sobre el DELETE normal):
  // un borrado permanente es una acción cualitativamente distinta y
  // destructiva, no una variante de "desactivar" — mejor que sea imposible
  // dispararla por accidente con la misma llamada de siempre.
  @Delete(':id/permanent')
  @HttpCode(HttpStatus.NO_CONTENT)
  hardDelete(
    @Param('id') id: string,
    @CurrentUser() currentUser: AccessTokenPayload,
  ) {
    return this.usersService.hardDelete(id, currentUser.sub);
  }
}
