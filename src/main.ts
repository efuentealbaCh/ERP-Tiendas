import { ClassSerializerInterceptor, ValidationPipe } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // En producción (`docker-compose.prod.yml`) Caddy hace de reverse proxy
  // delante del backend — sin esto, Express ve la IP interna de Caddy como
  // origen de *todas* las requests, lo que rompe tanto el rate limiting por
  // IP (`ThrottlerGuard`, ej. `AdminController`) como el campo `ip` que
  // `AdminKeyGuard` audita en `audit_logs` (todas las filas quedarían con
  // la misma IP inútil). `1` = confiar en un solo hop de proxy (Caddy).
  app.set('trust proxy', 1);

  // El access/refresh token y el token CSRF viajan como cookies (regla de
  // "Estándares de Calidad" del CLAUDE.md: httpOnly, nunca localStorage) —
  // Express no parsea `req.cookies` sin este middleware.
  app.use(cookieParser());

  // El frontend (Vite, otro origen/puerto) necesita esto para poder
  // pegarle a la API — sin CORS habilitado el navegador bloquea la
  // petición antes de que llegue acá. Configurable por env, nunca
  // abierto a cualquier origen (`origin: true`/`*`).
  app.enableCors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:5173',
    credentials: true,
  });

  // Todos los endpoints validan entrada mediante DTOs (class-validator);
  // whitelist/forbidNonWhitelisted rechazan payloads con propiedades no
  // declaradas en el DTO en vez de ignorarlas silenciosamente.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  // Aplica los decoradores `@Exclude()`/`@Expose()` de las entidades (ej.
  // `User.passwordHash`) a toda respuesta de la API — última barrera para
  // no filtrar campos sensibles aunque un service devuelva la entidad cruda.
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
}

void bootstrap();
