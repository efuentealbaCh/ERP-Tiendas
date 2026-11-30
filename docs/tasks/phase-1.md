# Fase 1: acceso, negocios, locales y miembros

**Resultado:** el operador crea un negocio e invita a su dueño; el dueño administra a sus empleados; nadie ve datos de otro negocio y cada cambio queda auditado.

**Depende de:** la fase 0 terminada. Cómo usar los agentes: [README.md](README.md).

## Decisiones (tomadas el 2026-11-30)

- [x] Seguridad por filas (RLS) además del filtro por `business_id`.
- [x] El operador crea los negocios por invitación; no hay registro público. El dueño gestiona a sus empleados.
- [x] Registro de auditoría de quién hizo y quién autorizó cada cambio.

Pendiente, sin bloquear el inicio: segundo factor para operador y dueños (antes del primer negocio real).

## Asignación

| Tarea | Agente | Modelo | Esfuerzo | Depende de | Revisa | Persona |
| ----- | ------ | ------ | -------- | ---------- | ------ | ------- |
| T1.0 Diseño de la fase | `arquitecto` | opus | high | Fase 0 | persona | |
| T1.1 Reglas compartidas | `backend` | sonnet | medium | T0.2 | `reviewer` | |
| T1.2 Base del aislamiento (RLS) | `dba` | opus | high | T1.0 | `reviewer`, `seguridad` | |
| T1.3 Tablas de acceso y negocios | `dba` | sonnet | high | T1.2 | `reviewer`, `seguridad` | |
| T1.4 Auditoría | `backend` | sonnet | high | T1.3 | `reviewer`, `seguridad` | |
| T1.5 Sesiones | `backend` | opus | high | T1.3 | `reviewer`, `seguridad` | |
| T1.6 Operador y alta de negocios | `backend` | sonnet | high | T1.4, T1.5 | `reviewer`, `seguridad` | |
| T1.7 Invitaciones, recuperación y correos | `backend` | sonnet | high | T1.6 | `reviewer`, `seguridad` | |
| T1.8 Contexto del negocio y locales | `backend` | sonnet | high | T1.4, T1.5 | `reviewer`, `seguridad` | |
| T1.9 Miembros y roles | `backend` | sonnet | high | T1.7, T1.8 | `reviewer`, `seguridad` | |
| T1.10 PIN | `backend` | sonnet | high | T1.9 | `reviewer`, `seguridad` | |
| T1.11 Activación de módulos | `backend` | sonnet | medium | T1.8 | `reviewer` | |
| T1.12 Conectar las pantallas | `frontend` | sonnet | medium | T1.5 a T1.11 | `reviewer` | |
| T1.13 Aislamiento y punta a punta | `qa` | sonnet | high | T1.12 | `reviewer` | |
| T1.14 Cierre de la fase | `devops` | sonnet | medium | T1.13 | `seguridad` | |

## Orden y trabajo en paralelo

| Ola | En paralelo |
| --- | ----------- |
| 1 | T1.0 y T1.1 |
| 2 | T1.2, luego T1.3 |
| 3 | T1.4 y T1.5 |
| 4 | T1.6 y T1.8 |
| 5 | T1.7 y T1.11 |
| 6 | T1.9, luego T1.10 |
| 7 | T1.12, T1.13 y T1.14, en ese orden |

T1.12 puede avanzar por partes a medida que cada api esté integrada.

## Detalle

Toda ruta de un negocio incluye su prueba de aislamiento: alguien de otro negocio recibe 404. Todo cambio de la lista de «Audit log» en `CLAUDE.md` escribe su registro en la misma transacción.

Como referencia para sesiones, CSRF y sus pruebas está el código anterior (commit `51fcedb`). Se porta el comportamiento, no el código.

- [ ] **T1.0 Diseño.** Contratos de la api de la fase (rutas, DTO, códigos de error) en `@app/types`, y el orden de las migraciones.
  - Listo cuando: una persona los aprueba antes de empezar T1.2.
- [ ] **T1.1 Reglas compartidas.** `normalizeRut`, `formatRut`, `normalizePhone`, `cleanLine`, `cleanText`, `nameKey`. `can()` ya existe: se amplía si hace falta.
  - Listo cuando: están en `@app/utils` con cobertura completa.
- [ ] **T1.2 Base del aislamiento.** `TenantDb.run`, permisos de los tres roles de base de datos y las pruebas generales de RLS.
  - Listo cuando: las cuatro pruebas de `CLAUDE.md` corren en CI como `erp_app` contra PostgreSQL real, y fallan si una tabla con `business_id` queda sin política.
- [ ] **T1.3 Tablas.** Las de la fase 1 de `docs/PRODUCT.md` (salvo `audit_log`), con sus políticas, incluida la lectura previa al contexto y la función de invitaciones.
  - Listo cuando: aplica sobre una base vacía y las restricciones y políticas se prueban.
- [ ] **T1.4 Auditoría.** Tabla de solo inserción, `AuditService.record` y la lista de campos permitidos por entidad.
  - Listo cuando: `UPDATE` y `DELETE` fallan, un rollback no deja registro y ninguna entrada guarda claves, PIN, tokens ni datos personales de clientes.
- [ ] **T1.5 Sesiones.** Ingreso, renovación con rotación y detección de reuso, cierre, cookies, CSRF por `Origin` y límite de intentos.
  - Listo cuando: las pruebas de punta a punta cubren ingreso, rotación, reuso y cierre.
- [ ] **T1.6 Operador.** `pnpm platform:create`, `pnpm business:create`, rutas `/api/platform/...`, suspender y reactivar.
  - Listo cuando: solo el operador accede, el negocio nace con una invitación de dueño y el rol de plataforma no puede leer datos del negocio.
- [ ] **T1.7 Invitaciones y correos.** Aceptar, reenviar, revocar y recuperar la clave, por la cola `email`.
  - Listo cuando: los enlaces son de un solo uso, vencen en 24 h y repetir el trabajo de correo es seguro.
- [ ] **T1.8 Negocio y locales.** Contexto por ruta, políticas de ruta, locales y negocio suspendido en solo lectura.
  - Listo cuando: pasan las pruebas de aislamiento, incluido un local de otro negocio.
- [ ] **T1.9 Miembros y roles.** El dueño invita, cambia y desactiva empleados, con roles y locales. El administrador no toca a los dueños.
  - Listo cuando: dos cambios simultáneos no pueden dejar el negocio sin dueño y nadie puede asignarse más permisos.
- [ ] **T1.10 PIN.** Por miembro y local: cambiar de cajero y, desde la fase 4, autorizar descuentos y devoluciones.
  - Listo cuando: se bloquea tras 5 intentos y no reemplaza la clave de la cuenta.
- [ ] **T1.11 Módulos.** `MODULE_DISABLED` en las rutas de un módulo apagado.
  - Listo cuando: se prueba con un módulo activado y uno apagado.
- [ ] **T1.12 Pantallas.** Conectar la plantilla: `lib/api.ts`, `AuthProvider`, ingreso, invitación, plataforma, equipo, ajustes y auditoría. Se eliminan la sesión y los datos simulados de estas pantallas.
  - Listo cuando: ninguna de esas pantallas usa `lib/demo`.
- [ ] **T1.13 Aislamiento y punta a punta.** Flujo completo en Playwright: operador crea el negocio, el dueño acepta, invita a un cajero y el cajero entra.
  - Listo cuando: el flujo pasa y cada ruta de negocio tiene su prueba de aislamiento.
- [ ] **T1.14 Cierre.** Ampliar el humo (ruta protegida sin sesión: 401; otro origen: 403) y auditoría de seguridad de la fase.
  - Listo cuando: no quedan hallazgos graves abiertos.
