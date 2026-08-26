import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Datos de entrada para crear una categoría. Validado por el
 * `ValidationPipe` global (ver `main.ts`) antes de llegar al controller.
 */
export class CreateCategoryDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;
}
