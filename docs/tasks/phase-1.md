# Fase 1: acceso, negocios, locales y miembros

**Resultado:** una persona entra al sistema, trabaja en su negocio y sus locales, invita a su equipo y activa módulos, sin ver nada de otros negocios.

**Depende de:** la fase 0 terminada.

## Decisiones previas (antes de T1.1)

- [ ] Seguridad por filas (RLS) en PostgreSQL: sí o no.
- [ ] Alta de negocios: registro propio del dueño o creación por el operador.
- [ ] Tabla general de auditoría: sí o no, y qué cambios registra.

## Tareas

Toda ruta de un negocio incluye su prueba de aislamiento: alguien de otro negocio recibe 404.

Como referencia para la sesión, la protección CSRF y sus pruebas, está el código anterior en `main` (commit `51fcedb`). Se porta el comportamiento, no el código.

- [ ] **T1.1 Reglas compartidas.** `normalizeRut`, `formatRut`, `normalizePhone`, `cleanLine`, `cleanText`, `nameKey` y `can(role, action)`.
  - Listo cuando: están en `@app/utils` con cobertura completa.
- [ ] **T1.2 Migración de acceso y negocios.** Tablas de la fase 1 de `docs/PRODUCT.md`, ajustadas a las decisiones previas.
  - Listo cuando: aplica sobre una base vacía y las restricciones se prueban.
- [ ] **T1.3 Sesiones.** Ingreso, renovación con rotación y detección de reuso, cierre, cookies, CSRF por `Origin` y límite de intentos.
  - Listo cuando: las pruebas de punta a punta cubren ingreso, rotación, reuso y cierre.
- [ ] **T1.4 Cuentas y correos.** Alta según la decisión previa, verificación, recuperación de clave y envío por la cola `email`.
  - Listo cuando: los enlaces son de un solo uso, vencen en 24 h y repetir el trabajo de correo es seguro.
- [ ] **T1.5 Negocios y locales.** Contexto del negocio por ruta, políticas de ruta y negocio suspendido en solo lectura.
  - Listo cuando: pasan las pruebas de aislamiento, incluido un local de otro negocio.
- [ ] **T1.6 Miembros y roles.** Invitaciones, roles, límite por local y al menos un dueño siempre.
  - Listo cuando: dos cambios simultáneos no pueden dejar el negocio sin dueño.
- [ ] **T1.7 PIN por miembro y local.** Para cambiar de cajero y, desde la fase 4, autorizar descuentos y devoluciones.
  - Listo cuando: se bloquea tras 5 intentos y no reemplaza la clave de la cuenta.
- [ ] **T1.8 Activación de módulos.** `MODULE_DISABLED` en las rutas de un módulo apagado.
  - Listo cuando: se prueba con un módulo activado y uno apagado.
- [ ] **T1.9 Pantallas.** Ingreso, recuperación, negocio, locales, miembros y módulos, en español.
  - Listo cuando: el flujo completo pasa en Playwright.
- [ ] **T1.10 Cierre.** Ampliar la prueba de humo con ruta protegida sin sesión (401) y petición de otro origen (403).
