import {
  ClassSerializerInterceptor,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import cookieParser from 'cookie-parser';
import type { Server } from 'http';
import request, { Response } from 'supertest';
import { Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { Role } from '../src/modules/users/entities/role.entity';
import { User } from '../src/modules/users/entities/user.entity';

interface RoleBody {
  id: string;
  name: string;
}

interface UserBody {
  id: string;
  username: string;
}

function body<T>(response: Response): T {
  return response.body as T;
}

/** Extrae el valor de una cookie del header `set-cookie` de una respuesta. */
function cookieValue(response: Response, name: string): string {
  const setCookie = (response.headers['set-cookie'] ??
    []) as unknown as string[];
  const line = setCookie.find((c) => c.startsWith(`${name}=`));
  if (!line) {
    throw new Error(`Cookie ${name} no encontrada en la respuesta`);
  }
  return line.split(';')[0].split('=')[1];
}

/**
 * E2E del flujo completo de `auth` contra la BD real: login → request
 * autenticado → refresh (con rotación) → reuso detectado → logout. Sin BD
 * de test separada todavía (mismo criterio que `users.e2e-spec.ts`) — cada
 * caso limpia lo que crea.
 */
describe('Auth (e2e)', () => {
  let app: INestApplication;
  let userRepository: Repository<User>;
  let roleRepository: Repository<Role>;
  const createdRoleIds: string[] = [];
  const createdUserIds: string[] = [];
  let adminAccessToken: string;
  let adminCsrfToken: string;

  const httpServer = () => app.getHttpServer() as Server;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(
      new ClassSerializerInterceptor(app.get(Reflector)),
    );
    await app.init();

    userRepository = moduleFixture.get(getRepositoryToken(User));
    roleRepository = moduleFixture.get(getRepositoryToken(Role));

    // `RolesController`/`UsersController` requieren `AuthGuard` — se usa el
    // admin sembrado por la migración `SeedAdminUser` (CLAUDE.md regla 21)
    // solo para poder crear los roles/usuarios de prueba de este archivo.
    const adminLogin = await request(httpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: 'ChangeMe123' })
      .expect(200);
    adminAccessToken = cookieValue(adminLogin, 'access_token');
    adminCsrfToken = cookieValue(adminLogin, 'csrf_token');
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await userRepository.delete(createdUserIds);
    }
    if (createdRoleIds.length > 0) {
      await roleRepository.delete(createdRoleIds);
    }
    await app.close();
  });

  /** Crea un rol + usuario de prueba y devuelve sus credenciales. */
  async function createTestUser(): Promise<{
    username: string;
    password: string;
  }> {
    const roleResponse = await request(httpServer())
      .post('/roles')
      .set('Cookie', [
        `access_token=${adminAccessToken}`,
        `csrf_token=${adminCsrfToken}`,
      ])
      .set('X-CSRF-Token', adminCsrfToken)
      .send({ name: `Rol Auth E2E ${Date.now()}` });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    const username = `authe2e_${Date.now()}`;
    const password = 'Passw0rd';
    const userResponse = await request(httpServer())
      .post('/users')
      .set('Cookie', [
        `access_token=${adminAccessToken}`,
        `csrf_token=${adminCsrfToken}`,
      ])
      .set('X-CSRF-Token', adminCsrfToken)
      .send({ username, password, roleId: role.id });
    createdUserIds.push(body<UserBody>(userResponse).id);

    return { username, password };
  }

  it('POST /auth/login rechaza credenciales inválidas con mensaje genérico', async () => {
    const response = await request(httpServer())
      .post('/auth/login')
      .send({ username: 'no-existe', password: 'lo-que-sea' })
      .expect(401);

    expect(body<{ message: string }>(response).message).toBe(
      'Usuario o contraseña incorrectos.',
    );
  });

  it('login → /auth/me autenticado con la cookie → logout revoca la sesión', async () => {
    const { username, password } = await createTestUser();

    const loginResponse = await request(httpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);

    const accessToken = cookieValue(loginResponse, 'access_token');
    const refreshToken = cookieValue(loginResponse, 'refresh_token');
    const csrfToken = cookieValue(loginResponse, 'csrf_token');

    // El body nunca debe traer los tokens ni el passwordHash.
    const loginBody = body<Record<string, unknown>>(loginResponse);
    expect(loginBody.accessToken).toBeUndefined();
    expect(loginBody.passwordHash).toBeUndefined();

    const meResponse = await request(httpServer())
      .get('/auth/me')
      .set('Cookie', [`access_token=${accessToken}`])
      .expect(200);
    expect(body<{ username: string }>(meResponse).username).toBe(username);

    // Logout sin el header CSRF: debe rechazarse (double-submit cookie).
    await request(httpServer())
      .post('/auth/logout')
      .set('Cookie', [
        `refresh_token=${refreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .expect(403);

    await request(httpServer())
      .post('/auth/logout')
      .set('Cookie', [
        `refresh_token=${refreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .expect(204);

    // El refresh token ya revocado no debe poder rotarse de nuevo.
    await request(httpServer())
      .post('/auth/refresh')
      .set('Cookie', [
        `refresh_token=${refreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .expect(401);
  });

  it('POST /auth/refresh rota el token y detecta reuso revocando toda la sesión', async () => {
    const { username, password } = await createTestUser();

    const loginResponse = await request(httpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);
    const oldRefreshToken = cookieValue(loginResponse, 'refresh_token');
    const csrfToken = cookieValue(loginResponse, 'csrf_token');

    const refreshResponse = await request(httpServer())
      .post('/auth/refresh')
      .set('Cookie', [
        `refresh_token=${oldRefreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .expect(200);
    const newRefreshToken = cookieValue(refreshResponse, 'refresh_token');
    expect(newRefreshToken).not.toBe(oldRefreshToken);

    // Reusar el token viejo (ya rotado) debe fallar Y revocar la sesión nueva también.
    await request(httpServer())
      .post('/auth/refresh')
      .set('Cookie', [
        `refresh_token=${oldRefreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .expect(401);

    await request(httpServer())
      .post('/auth/refresh')
      .set('Cookie', [
        `refresh_token=${newRefreshToken}`,
        `csrf_token=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .expect(401);
  });

  it('rutas protegidas rechazan sin cookie de access token', async () => {
    await request(httpServer()).get('/auth/me').expect(401);
  });
});
