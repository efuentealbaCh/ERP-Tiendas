import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Client } from './entities/client.entity';

/**
 * Servicio placeholder: sin lógica de negocio todavía.
 */
@Injectable()
export class ClientsService {
  constructor(
    @InjectRepository(Client)
    private readonly clientsRepository: Repository<Client>,
  ) {}

  async findById(id: string): Promise<Client | null> {
    return this.clientsRepository.findOneBy({ id });
  }
}
