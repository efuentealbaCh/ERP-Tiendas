# Cómo colaborar

## Antes de empezar

Lee en este orden:

1. [CLAUDE.md](CLAUDE.md): stack y reglas de negocio.
2. [docs/PRODUCT.md](docs/PRODUCT.md): alcance y modelo de datos.
3. [ROADMAP.md](ROADMAP.md) y el archivo de la fase en `docs/tasks/`: qué hay que hacer.
4. [apps/web/AGENTS.md](apps/web/AGENTS.md): si vas a tocar pantallas.

## Tomar una tarea

1. Anota tu nombre en la columna «Persona» del archivo de la fase.
2. Revisa de qué tareas depende: deben estar integradas.
3. Trabaja solo en esa tarea y, en el mismo pull request, actualiza su estado.

Cada quien usa las herramientas de IA como prefiera. Quien abre el pull request responde por el resultado.

## Preparar el equipo

Requisitos: Node 24 y pnpm 12. Docker se necesitará desde la tarea T0.3.

```bash
pnpm install
pnpm dev        # plantilla de interfaz en http://localhost:3100
```

Comandos disponibles hoy:

```bash
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
```

La web usa los paquetes compartidos compilados. `pnpm dev`, `build`, `typecheck` y `test` los compilan solos; si ejecutas un comando de un solo paquete (por ejemplo `pnpm --filter @app/web test`) en una copia recién clonada, corre antes `pnpm build:packages`.

Los demás comandos de `CLAUDE.md` (infraestructura, base de datos, pruebas de integración y humo) se crean en las tareas de la fase 0.

## Ramas y pull requests

| Rama | Para qué |
| ---- | -------- |
| `main` | Lo que está en producción. Solo recibe pull requests desde `develop` |
| `develop` | Integración del trabajo diario |
| `feat/…`, `fix/…`, `chore/…`, `docs/…`, `infra/…` | Una tarea. Salen de `develop` y vuelven por pull request |

```bash
git switch develop && git pull
git switch -c feat/t1-1-shared-rules
```

- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/), en inglés: `feat(auth): rotate refresh tokens`.
- Un pull request por tarea. En la descripción: la tarea, qué cambia, cómo se probó y qué queda pendiente.
- Antes de integrar: comandos de calidad en verde y aprobación de otra persona.
- Revisa con especial cuidado la seguridad de los cambios en sesiones, invitaciones, PIN, permisos, RLS, datos personales, archivos o dependencias nuevas.
- No se sube ningún `.env` ni secretos.

## Decisiones

Si una tarea necesita algo de «Open decisions» en `CLAUDE.md`, detente y pregunta. Al decidirlo, actualiza `CLAUDE.md` y `docs/PRODUCT.md` en el mismo pull request.
