import {
  IsEmail,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';

// Exactamente #RRGGBB — mismo formato que exige el frontend (ColorField/
// contrast.ts). `@IsHexColor()` de class-validator es más permisivo (acepta
// sin '#', abreviado de 3 dígitos, etc.); acá interesa que lo que se guarda
// sea siempre parseable por la fórmula de contraste WCAG sin ambigüedad.
const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

/**
 * Todos los campos opcionales a propósito: un mismo DTO cubre tanto la
 * primera configuración (nada existe todavía) como ediciones parciales
 * posteriores — no hay un "create" separado para una tabla singleton.
 */
export class UpdateBusinessProfileDto {
  @IsOptional()
  @IsString()
  businessName?: string;

  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  taxId?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, {
    message: 'primaryColor debe ser un hex #RRGGBB',
  })
  primaryColor?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, {
    message: 'secondaryColor debe ser un hex #RRGGBB',
  })
  secondaryColor?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  // El frontend (BrandingSettings) siempre manda el valor crudo del input,
  // nunca `|| undefined` (para poder limpiar el campo con un PATCH) — así
  // que un email "sin configurar" llega como `''`, no como `undefined`.
  // `@IsOptional()` por sí solo no lo cubre (solo salta null/undefined), de
  // ahí el `@ValidateIf` adicional para no rechazar el string vacío.
  @IsOptional()
  @ValidateIf((dto: UpdateBusinessProfileDto) => dto.email !== '')
  @IsEmail()
  email?: string;
}
