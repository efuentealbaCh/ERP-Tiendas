import { ClassSerializerInterceptor, ValidationPipe } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  // `bufferLogs`: retiene los logs del arranque (antes de que el logger de
  // Pino quede instalado abajo) en vez de perderlos o mandarlos con el
  // logger default de Nest.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });

  // Reemplaza el logger default de Nest (consola sin estructura) por el
  // logger JSON de Pino en toda la app — incluye lo que loguea `Logger` de
  // `@nestjs/common` en cualquier otro archivo (ej. `HttpExceptionFilter`),
  // no solo el logging automático de requests HTTP que arma `nestjs-pino`.
  app.useLogger(app.get(Logger));

  // Headers de seguridad HTTP (CSP, X-Frame-Options, X-Content-Type-Options,
  // etc.) que Nest no pone por defecto — ver "Estándares de Calidad" del
  // CLAUDE.md. CSP con `'unsafe-inline'` en script/style-src a propósito:
  // Swagger UI (`/docs`, ver más abajo) inyecta script/estilos inline para
  // renderizarse. Riesgo real bajo — esta API no sirve HTML con contenido
  // de usuario en ninguna otra ruta, solo JSON.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'script-src': ["'self'", "'unsafe-inline'"],
          'style-src': ["'self'", "'unsafe-inline'"],
        },
      },
    }),
  );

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

  // Documentación viva generada desde los DTOs/controllers existentes
  // (`@nestjs/swagger` introspecciona `class-validator` + los tipos de
  // TypeScript) — ver "Estándares de Calidad" del CLAUDE.md. `cookieAuth`
  // documenta el esquema real (cookie httpOnly `access_token`), no un
  // Bearer token que esta API nunca usa.
  const swaggerConfig = new DocumentBuilder()
    .setTitle('ERP-Tiendas API')
    .setDescription(
      'API del backend de ERP-Tiendas. Autenticación real vía cookie httpOnly ' +
        '(`POST /auth/login`) + header `X-CSRF-Token` en mutaciones — ver regla 21 de CLAUDE.md.',
    )
    .setVersion('1.0')
    .addCookieAuth('access_token', {
      type: 'apiKey',
      in: 'cookie',
      name: 'access_token',
    })
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, swaggerDocument);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
}

void bootstrap();
