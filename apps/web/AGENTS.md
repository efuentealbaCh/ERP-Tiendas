# Web: guía de la plantilla de interfaz

Base visual con **datos de ejemplo**. No llama a ninguna api ni guarda nada. Las reglas generales están en el [CLAUDE.md](../../CLAUDE.md) de la raíz.

```bash
pnpm dev          # http://localhost:3100
pnpm build && pnpm --filter @app/web start
```

La barra amarilla permite ver la interfaz con cada rol y con módulos encendidos o apagados.

## Estructura

| Carpeta | Contenido |
| ------- | --------- |
| `app/routes/` | Una ruta por archivo, con nombres en español |
| `app/components/ui/` | Componentes de shadcn. Se agregan con su CLI |
| `app/components/layout/` | Menú de la aplicación y marco sin sesión |
| `app/components/shared/` | Piezas reutilizables del ERP |
| `app/lib/` | Lógica sin interfaz, con pruebas de vitest |
| `app/lib/demo/` | Datos y sesión simulados. **Se borra al conectar la api** |
| `app/styles/globals.css` | Tokens del tema |

`app/routeTree.gen.ts` se genera con `pnpm dev` o `pnpm build`: no se edita, pero sí se sube a git.

## Rutas

| Ruta | Pantalla | Render |
| ---- | -------- | ------ |
| `/` | Portada pública | Servidor |
| `/ingresar`, `/invitacion` | Acceso. No hay registro público | Servidor |
| `/plataforma` | Operador: crea negocios | Cliente |
| `/inicio`, `/caja`, `/inventario`, `/agenda`, `/clientes`, `/equipo`, `/auditoria`, `/ajustes` | Aplicación del negocio (`routes/_app/`) | Cliente |
| `/healthz` | Señal de vida del contenedor | Servidor |

## Crear una pantalla

1. Crea `app/routes/_app/<ruta>.tsx`.
2. Agrega su entrada en `app/lib/navigation.ts` (ruta, texto, permiso y módulo) y su ícono en `app-shell.tsx`. El menú y los estados «Sin acceso» y «Módulo desactivado» salen de ahí.
3. Si necesita un permiso nuevo, agrégalo en `packages/utils/src/permissions.ts` con su prueba. **No compares nombres de rol en las pantallas.**
4. Usa las piezas compartidas:

| Pieza | Para qué |
| ----- | -------- |
| `PageHeader` | Título, bajada y acciones |
| `DataTable` | Listados. Referencia: `inventario.tsx` |
| `StatCard` | Indicadores |
| `StatusBadge` | Estados. Siempre con texto, no solo color |
| `EmptyState` | Sin datos o sin acceso |
| `FormField` | Campos con react-hook-form y zod. Referencia: `ingresar.tsx` |

## Reglas

- Textos en español de Chile. Código en inglés.
- Montos con `formatClp()`; reglas de negocio desde `@app/utils`, nunca reescritas aquí.
- Colores solo con los tokens (`bg-card`, `text-primary`, `bg-warning-surface`). Para cambiar la marca, edita `--primary` y `--ring`.
- Cada pantalla debe funcionar a 360 px sin desplazamiento horizontal de la página y poder usarse con teclado.
- Los formularios llevan `method="post"`, para que nada llegue a la URL si se envían antes de cargar la aplicación.
- Ocultar un botón no protege nada: la api es la que autoriza.

## Pendiente (no incluido en la plantilla)

`lib/api.ts`, `AuthProvider`, `lib/safe-next.ts`, el cambio de negocio o local, el PIN de autorización y las pruebas de Playwright. Se construyen en las fases que los necesitan.
