import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../src/app.module';

/**
 * E2E del flujo feliz de `GET /health` — sin guard, sin BD de test propia
 * que limpiar (no escribe nada). El caso de falla (Postgres/Redis caídos)
 * ya se verificó a mano contra el backend real (ver ROADMAP.md); acá se
 * cubre lo que sí puede correr en CI de forma determinística: ambas
 * dependencias están arriba en el pipeline (services de Postgres/Redis).
 */
describe('Health (e2e)', () => {
  let app: INestApplication;

  const httpServer = () => app.getHttpServer() as Server;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health responde 200 con Postgres y Redis arriba', async () => {
    const response = await request(httpServer()).get('/health').expect(200);

    expect(response.body).toMatchObject({
      status: 'ok',
      info: {
        database: { status: 'up' },
        redis: { status: 'up' },
      },
    });
  });
});
