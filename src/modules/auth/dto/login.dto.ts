import { IsNotEmpty, IsString } from 'class-validator';

/**
 * A propósito sin política de password acá (a diferencia de `CreateUserDto`):
 * un login no valida "requisitos" de la contraseña, solo que venga algo —
 * el password se compara contra el hash guardado y punto. Imponer aquí la
 * misma regex que en el alta solo serviría para dar una pista extra a un
 * atacante sobre el formato esperado, sin ganar nada en seguridad real.
 */
export class LoginDto {
  @IsString()
  @IsNotEmpty()
  username: string;

  @IsString()
  @IsNotEmpty()
  password: string;
}
