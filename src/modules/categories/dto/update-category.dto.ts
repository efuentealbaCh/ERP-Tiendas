import { PartialType } from '@nestjs/mapped-types';
import { CreateCategoryDto } from './create-category.dto';

/**
 * Mismos campos que `CreateCategoryDto`, todos opcionales — un update
 * puede tocar solo `name`, solo `description`, o ambos.
 */
export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}
