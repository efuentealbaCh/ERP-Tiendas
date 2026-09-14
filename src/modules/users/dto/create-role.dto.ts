import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Datos de entrada para crear un rol (ej. "Cajero", "Gerente", "Barbero").
 * Validado por el `ValidationPipe` global (ver `main.ts`).
 */
export class CreateRoleDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;
}
