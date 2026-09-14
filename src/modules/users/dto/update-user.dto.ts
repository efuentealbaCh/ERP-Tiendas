import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateUserDto } from './create-user.dto';

/**
 * `password` queda opcional (vía `PartialType`) pero conserva la misma
 * política de la creación cuando sí se envía — cambiar de contraseña no
 * puede saltarse la regla mínima. `active` se agrega acá (no en el create:
 * un usuario nuevo siempre nace activo) para poder desactivar/reactivar sin
 * un endpoint aparte — ver nota de borrado lógico en `UsersService.remove`.
 */
export class UpdateUserDto extends PartialType(CreateUserDto) {
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}
