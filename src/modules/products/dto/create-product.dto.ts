import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
} from 'class-validator';
import { ProductSaleMode, ProductUnitType } from '../entities/product.entity';

/**
 * Datos de entrada para crear un producto. Nótese que NO incluye
 * `averageCost` (lo gestiona el sistema, arranca en 0 vía default de la
 * entidad) ni `isActive` (arranca en `true` por default).
 */
export class CreateProductDto {
  @IsString()
  @IsOptional()
  sku?: string;

  @IsString()
  @IsOptional()
  barcode?: string;

  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsUUID()
  categoryId: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  price: number;

  @IsEnum(ProductUnitType)
  unitType: ProductUnitType;

  @IsEnum(ProductSaleMode)
  saleMode: ProductSaleMode;

  @IsOptional()
  @IsString()
  quickAccessAlias?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  minStockThreshold?: number;

  @IsOptional()
  @IsBoolean()
  expirationTracked?: boolean;
}
