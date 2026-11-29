import {
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MinLength,
} from 'class-validator';

// Política mínima de password (regla comercial de CLAUDE.md): al menos 8
// caracteres, con letras y números — evita passwords triviales tipo
// "12345678" o "aaaaaaaa" sin obligar símbolos/mayúsculas, que en un local
// chico terminan anotados en un papel de todas formas.
const PASSWORD_POLICY_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).+$/;

/**
 * Datos de entrada para crear un usuario. `password` viaja en texto plano
 * solo hasta el `UsersService`, que lo hashea con bcrypt antes de persistir
 * — nunca se guarda ni se loguea tal cual.
 */
export class CreateUserDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @Matches(PASSWORD_POLICY_PATTERN, {
    message: 'La contraseña debe incluir al menos una letra y un número',
  })
  password: string;

  @IsUUID()
  roleId: string;
}
