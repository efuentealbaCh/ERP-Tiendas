import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CategoriesService } from '../categories/categories.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { Product } from './entities/product.entity';

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product)
    private readonly productsRepository: Repository<Product>,
    private readonly categoriesService: CategoriesService,
  ) { }

  async create(dto: CreateProductDto): Promise<Product> {
    await this.categoriesService.findOrFail(dto.categoryId);
    const product = this.productsRepository.create({
      ...dto,
      price: dto.price.toString(),
      minStockThreshold: dto.minStockThreshold?.toString(),
    });
    return this.productsRepository.save(product);
  }

  async findAll(): Promise<Product[]> {
    return this.productsRepository.find();
  }

  async findById(id: string): Promise<Product | null> {
    return this.productsRepository.findOneBy({ id });
  }

  async findOrFail(id: string): Promise<Product> {
    const product = await this.findById(id);
    if (!product) {
      throw new NotFoundException(`Producto con ID ${id} no encontrado`);
    }
    return product;
  }

  async update(id: string, dto: UpdateProductDto): Promise<Product> {
    const product = await this.findOrFail(id);

    if (dto.categoryId) {
      await this.categoriesService.findOrFail(dto.categoryId);
    }
    Object.assign(product, {
      ...dto,
      ...(dto.price !== undefined && { price: dto.price.toString() }),
      ...(dto.minStockThreshold !== undefined && {
        minStockThreshold: dto.minStockThreshold.toString(),
      }),
    });
    return this.productsRepository.save(product);
  }

  async remove(id: string): Promise<void> {
    const product = await this.findOrFail(id);
    await this.productsRepository.remove(product);
  }
}
