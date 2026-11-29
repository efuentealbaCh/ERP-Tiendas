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
import request, { Response, Test as SupertestRequest } from 'supertest';
import { Repository } from 'typeorm';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { Role } from '../src/modules/users/entities/role.entity';
import { User } from '../src/modules/users/entities/user.entity';

interface RoleBody {
  id: string;
  name: string;
  description: string | null;
}

interface UserBody {
  id: string;
  username: string;
  active: boolean;
  passwordHash?: string;
}

// `response.body` de supertest es `any` por diseño (no conoce el shape de
// la respuesta) — este helper es el único punto que castea, para no repetir
// `as RoleBody`/`as UserBody` sueltos por todo el archivo.
function body<T>(response: Response): T {
  return response.body as T;
}

/**
 * E2E de `users`/`roles` contra la BD real (misma configuración que
 * `main.ts`, ver `app.useGlobalPipes`/`useGlobalInterceptors` ahí) — no hay
 * BD de test separada todavía, así que cada caso limpia lo que crea.
 *
 * `UsersController`/`RolesController` requieren `AuthGuard` (ver CLAUDE.md
 * regla 21) — cada request pasa por `auth()` para adjuntar las cookies de
 * sesión + el header CSRF, usando al usuario admin sembrado por la
 * migración `SeedAdminUser`.
 */
describe('Users & Roles (e2e)', () => {
  let app: INestApplication;
  let userRepository: Repository<User>;
  let roleRepository: Repository<Role>;
  const createdRoleIds: string[] = [];
  const createdUserIds: string[] = [];
  let accessToken: string;
  let csrfToken: string;
  let adminUserId: string;

  // `INestApplication.getHttpServer()` está tipado `any` en Nest — este
  // helper concentra el cast en un solo lugar en vez de repetirlo en cada
  // llamada a `request(...)`.
  const httpServer = () => app.getHttpServer() as Server;

  /** Adjunta las cookies de sesión admin + header CSRF a cualquier request. */
  function auth(req: SupertestRequest): SupertestRequest {
    return req
      .set('Cookie', [`access_token=${accessToken}`, `csrf_token=${csrfToken}`])
      .set('X-CSRF-Token', csrfToken);
  }

  function cookieValue(response: Response, name: string): string {
    const setCookie = (response.headers['set-cookie'] ??
      []) as unknown as string[];
    const line = setCookie.find((c) => c.startsWith(`${name}=`));
    if (!line) {
      throw new Error(`Cookie ${name} no encontrada en la respuesta`);
    }
    return line.split(';')[0].split('=')[1];
  }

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

    // Usuario sembrado por la migración `SeedAdminUser` — ver CLAUDE.md
    // regla 21. Si no existe (BD sin migrar), este login falla y avisa
    // con un error claro en vez de un 401 sin contexto en cada test.
    const loginResponse = await request(httpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: 'ChangeMe123' })
      .expect(200);
    accessToken = cookieValue(loginResponse, 'access_token');
    csrfToken = cookieValue(loginResponse, 'csrf_token');
    adminUserId = body<UserBody>(loginResponse).id;
  });

  afterAll(async () => {
    // Borrado físico directo por repositorio (no vía la API): el endpoint
    // DELETE de `users` es un soft-delete a propósito (regla de negocio),
    // pero acá interesa dejar la BD de desarrollo exactamente como estaba
    // antes de correr el test, no con cuentas de prueba inactivas colgando.
    if (createdUserIds.length > 0) {
      await userRepository.delete(createdUserIds);
    }
    if (createdRoleIds.length > 0) {
      await roleRepository.delete(createdRoleIds);
    }
    await app.close();
  });

  it('POST /users sin sesión rechaza con 401', async () => {
    await request(httpServer())
      .post('/users')
      .send({ username: 'sin-sesion', password: 'Passw0rd', roleId: 'x' })
      .expect(401);
  });

  it('usuario logueado sin rol "Administrador" rechaza con 403 en /users y /roles', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol No Admin E2E ${Date.now()}`,
    });
    const nonAdminRole = body<RoleBody>(roleResponse);
    createdRoleIds.push(nonAdminRole.id);

    const username = `e2e_noadmin_${Date.now()}`;
    const password = 'Passw0rd';
    const userResponse = await auth(request(httpServer()).post('/users')).send({
      username,
      password,
      roleId: nonAdminRole.id,
    });
    createdUserIds.push(body<UserBody>(userResponse).id);

    const loginResponse = await request(httpServer())
      .post('/auth/login')
      .send({ username, password })
      .expect(200);
    const nonAdminAccessToken = cookieValue(loginResponse, 'access_token');
    const nonAdminCsrfToken = cookieValue(loginResponse, 'csrf_token');
    const asNonAdmin = (req: SupertestRequest): SupertestRequest =>
      req
        .set('Cookie', [
          `access_token=${nonAdminAccessToken}`,
          `csrf_token=${nonAdminCsrfToken}`,
        ])
        .set('X-CSRF-Token', nonAdminCsrfToken);

    // Autenticado (pasa AuthGuard) pero sin el rol requerido (RoleGuard) —
    // 403, no 401: la sesión es válida, lo que falta es autorización.
    await asNonAdmin(request(httpServer()).get('/users')).expect(403);
    await asNonAdmin(request(httpServer()).get('/roles')).expect(403);
    await asNonAdmin(request(httpServer()).post('/roles'))
      .send({ name: 'Intento no autorizado' })
      .expect(403);
  });

  it('POST /roles crea un rol', async () => {
    const response = await auth(request(httpServer()).post('/roles'))
      .send({ name: `Rol E2E ${Date.now()}` })
      .expect(201);

    const role = body<RoleBody>(response);
    expect(role.id).toBeDefined();
    createdRoleIds.push(role.id);
  });

  it('POST /users rechaza un password que no cumple la política mínima', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol E2E ${Date.now()}`,
    });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    await auth(request(httpServer()).post('/users'))
      .send({
        username: `e2e_${Date.now()}`,
        password: 'short1',
        roleId: role.id,
      })
      .expect(400);
  });

  it('POST /users crea un usuario y nunca devuelve passwordHash', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol E2E ${Date.now()}`,
    });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    const username = `e2e_${Date.now()}`;
    const response = await auth(request(httpServer()).post('/users'))
      .send({ username, password: 'Passw0rd', roleId: role.id })
      .expect(201);

    const user = body<UserBody>(response);
    expect(user.username).toBe(username);
    expect(user.passwordHash).toBeUndefined();
    createdUserIds.push(user.id);
  });

  it('login flow completo: crear usuario → listar → desactivar (soft-delete) → reactivar', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol E2E ${Date.now()}`,
    });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    const username = `e2e_${Date.now()}`;
    const createdResponse = await auth(request(httpServer()).post('/users'))
      .send({ username, password: 'Passw0rd', roleId: role.id })
      .expect(201);
    const created = body<UserBody>(createdResponse);
    createdUserIds.push(created.id);

    const listResponse = await auth(request(httpServer()).get('/users')).expect(
      200,
    );
    const list = body<UserBody[]>(listResponse);
    expect(list.some((u) => u.id === created.id)).toBe(true);

    await auth(request(httpServer()).delete(`/users/${created.id}`)).expect(
      204,
    );
    const afterDeleteResponse = await auth(
      request(httpServer()).get(`/users/${created.id}`),
    ).expect(200);
    expect(body<UserBody>(afterDeleteResponse).active).toBe(false);

    const reactivatedResponse = await auth(
      request(httpServer()).patch(`/users/${created.id}`),
    )
      .send({ active: true })
      .expect(200);
    expect(body<UserBody>(reactivatedResponse).active).toBe(true);
  });

  it('DELETE /roles falla con 409 si el rol tiene usuarios asignados', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol E2E ${Date.now()}`,
    });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    const createdResponse = await auth(
      request(httpServer()).post('/users'),
    ).send({
      username: `e2e_${Date.now()}`,
      password: 'Passw0rd',
      roleId: role.id,
    });
    createdUserIds.push(body<UserBody>(createdResponse).id);

    await auth(request(httpServer()).delete(`/roles/${role.id}`)).expect(409);
  });

  it('DELETE /users/:id/permanent borra la fila de verdad (a diferencia del soft-delete normal)', async () => {
    const roleResponse = await auth(request(httpServer()).post('/roles')).send({
      name: `Rol E2E ${Date.now()}`,
    });
    const role = body<RoleBody>(roleResponse);
    createdRoleIds.push(role.id);

    const createdResponse = await auth(request(httpServer()).post('/users'))
      .send({
        username: `e2e_${Date.now()}`,
        password: 'Passw0rd',
        roleId: role.id,
      })
      .expect(201);
    const created = body<UserBody>(createdResponse);

    await auth(
      request(httpServer()).delete(`/users/${created.id}/permanent`),
    ).expect(204);

    // A diferencia del soft-delete (que deja la fila con active:false y
    // sigue devolviendo 200 en un GET posterior), acá la fila ya no existe.
    await auth(request(httpServer()).get(`/users/${created.id}`)).expect(404);
    // No hace falta agregarlo a `createdUserIds` para el cleanup — ya no existe.
  });

  it('DELETE /users/:id/permanent rechaza con 409 si intentás eliminarte a vos mismo', async () => {
    await auth(
      request(httpServer()).delete(`/users/${adminUserId}/permanent`),
    ).expect(409);

    // El admin sigue pudiendo loguearse — no se tocó nada.
    await request(httpServer())
      .post('/auth/login')
      .send({ username: 'admin', password: 'ChangeMe123' })
      .expect(200);
  });
});
