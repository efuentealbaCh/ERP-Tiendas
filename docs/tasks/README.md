# Tareas y asignación de agentes

Cada tarea tiene un agente responsable, un modelo y un nivel de esfuerzo de Claude Code. La persona que toma la tarea lanza ese agente y **responde por el resultado**.

## Cómo trabajar una tarea

1. Anota tu nombre en la columna «Persona» del archivo de la fase.
2. Crea una rama desde `develop` (ver [CONTRIBUTING.md](../../CONTRIBUTING.md)).
3. Lee `CLAUDE.md`, `docs/PRODUCT.md` y la tarea.
4. Lanza el agente con su modelo y esfuerzo. Ejemplo de pedido:

   > Usa el agente `backend` con modelo `sonnet` y esfuerzo `high` para la tarea T1.9 de `docs/tasks/phase-1.md`. Respeta `CLAUDE.md`. Escribe primero las pruebas de permisos y de aislamiento. No avances a otras tareas.

5. Pasa las revisiones indicadas **antes** de pedir la integración.
6. En el mismo pull request, marca la tarea como hecha.

## Agentes

| Agente | Se usa para | Modelo base | Esfuerzo base |
| ------ | ----------- | ----------- | ------------- |
| `orquestador` | Ordenar el trabajo de una fase nueva (no programa) | opus | high |
| `arquitecto` | Contratos de api, límites entre módulos, decisiones | opus | high |
| `dba` | Esquema, migraciones, políticas RLS, índices | sonnet | high |
| `backend` | Api, lógica de negocio, workers | sonnet | medium |
| `frontend` | Pantallas web | sonnet | medium |
| `devops` | Docker, CI, despliegue, respaldos | sonnet | medium |
| `qa` | Pruebas de integración, concurrencia y de punta a punta | sonnet | medium |
| `debugger` | Causa raíz de un fallo | sonnet | high |
| `reviewer` | Revisión de código, solo lectura | opus | high |
| `seguridad` | Auditoría de seguridad, solo lectura | opus | high |
| `documentador` | README y guías | haiku | low |

Estos agentes **no vienen en el repositorio**: son definiciones personales de Claude Code. Quien no las tenga debe pedirlas al responsable del proyecto, o usar el agente general indicando el rol, el modelo y el esfuerzo.

## Criterio de modelo y esfuerzo

Cuando una tarea se aparta del valor base, es por riesgo:

- **opus, high:** un error deja ver datos de otro negocio o permite tomar una sesión (aislamiento, sesiones, diseño de la fase).
- **sonnet, high:** hay concurrencia, permisos, dinero o una tecnología nueva para el equipo.
- **sonnet, medium:** trabajo con un patrón ya establecido.
- **haiku, low:** documentación mecánica.

Si un agente falla dos veces en lo mismo, no repitas el pedido: pasa a `debugger` o sube el esfuerzo.

## Revisiones obligatorias

| Cuándo | Agente |
| ------ | ------ |
| Todo pull request con código | `reviewer` (opus, high) |
| Sesiones, invitaciones, PIN, permisos, RLS, datos personales, archivos o dependencias nuevas | además `seguridad` (opus, high) |

La revisión de un agente **no reemplaza** la de una persona: cada pull request necesita la aprobación de otro integrante.
