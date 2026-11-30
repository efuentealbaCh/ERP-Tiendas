# Cómo colaborar

## Antes de empezar

Lee en este orden:

1. [CLAUDE.md](CLAUDE.md): stack y reglas de negocio.
2. [docs/PRODUCT.md](docs/PRODUCT.md): alcance y modelo de datos.
3. [docs/tasks/README.md](docs/tasks/README.md): cómo tomar una tarea y qué agente usar.
4. [apps/web/AGENTS.md](apps/web/AGENTS.md): si vas a tocar pantallas.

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
- Antes de pedir la integración: comandos de calidad en verde, revisiones de la tarea hechas y aprobación de otra persona.
- No se sube ningún `.env` ni secretos.

## Decisiones

Si una tarea necesita algo de «Open decisions» en `CLAUDE.md`, detente y pregunta. Al decidirlo, actualiza `CLAUDE.md` y `docs/PRODUCT.md` en el mismo pull request.
