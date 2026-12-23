# Web: guía de la aplicación

Las pantallas de la fase 1, el catálogo y el inicio usan la api. Caja, inventario, agenda y clientes todavía muestran **datos de ejemplo**: exigen ingresar y lo avisan en pantalla. Las reglas generales están en el [CLAUDE.md](../../CLAUDE.md) de la raíz.

```bash
pnpm dev          # http://localhost:3100 (la api en :3000; APP_URL debe ser el origen de la web)
pnpm build && pnpm --filter @app/web start
```

## Estructura

| Carpeta | Contenido |
| ------- | --------- |
| `app/routes/` | Una ruta por archivo, con nombres en español |
| `app/components/ui/` | Componentes de shadcn. Se agregan con su CLI |
| `app/components/layout/` | Menú de la aplicación y marco sin sesión |
| `app/components/shared/` | Piezas reutilizables del ERP |
| `app/components/{auth,team,settings}/` | Piezas de un área |
| `app/hooks/` | Datos y estado de interfaz |
| `app/lib/` | Cliente de la api, sesión, negocio activo y lógica con pruebas de vitest |
| `app/lib/demo/` | Datos ficticios de las secciones sin conectar. **Ninguna pantalla conectada los importa** |
| `app/start.ts` | Middleware del servidor: CSP con un nonce por solicitud |
| `app/styles/globals.css` | Tokens del tema |

`app/routeTree.gen.ts` se genera con `pnpm dev` o `pnpm build`: no se edita, pero sí se sube a git.

## Rutas

| Ruta | Pantalla | Render |
| ---- | -------- | ------ |
| `/` | Portada pública | Servidor |
| `/ingresar`, `/invitacion`, `/recuperar` | Acceso. No hay registro público. Los enlaces de correo llevan `#token=…` | Servidor |
| `/plataforma` | Operador | Cliente |
| `/equipo`, `/auditoria`, `/ajustes`, `/cuenta` | Aplicación del negocio (`routes/_app/`), conectada | Cliente |
| `/catalogo`, `/catalogo/nuevo?tipo=producto\|servicio`, `/catalogo/$itemId`, `/catalogo/categorias` | Productos, servicios y categorías, conectada. Qué puede cambiar cada persona sale de `useCatalogAccess()` | Cliente |
| `/inicio` | Cifras de hoy según el rol y los módulos, y «Ventas y compras» para dueño y administrador, conectada | Cliente |
| `/caja`, `/inventario`, `/agenda`, `/clientes` | Igual, con datos de ejemplo | Cliente |
| `/healthz` | Señal de vida del contenedor | Servidor |

## Sesión y api

- La api se llama **solo** con `api.request()` (`lib/api.ts`). Los errores son `ApiError`: decide por `code` y muestra `message`.
- Ante `UNAUTHENTICATED` renueva con el candado `erp-refresh` (Web Locks, entre pestañas). No renueva en `login`, `logout`, `refresh`, invitaciones ni recuperación; sí en `/auth/me` y `/auth/password`. Una solicitud que rote el token usa `sessionLock: true`.
- Solo un 401 de la renovación cierra la sesión: con un 429, un 5xx o sin red la persona sigue dentro.
- Una pantalla con sesión va bajo `_app/` o envuelta en `RequireSession`. `next` pasa siempre por `safeNext()`.
- Negocio, local, roles y módulos: `useBusiness()`. Rutas: `businessPath()`. En `localStorage` solo van ids (`lib/selection.ts`). `/cuenta` usa `useOptionalBusiness()` porque el operador no tiene negocio.
- Con un cajero activo los roles ya son los del cajero. La pantalla para cambiarlo llega con `/caja` (fase 4).
- Con `readOnly` (negocio suspendido) los botones que escriben van deshabilitados.

## Crear una pantalla

1. Crea `app/routes/_app/<ruta>.tsx`.
2. Agrega su entrada en `app/lib/navigation.ts` (ruta, texto, permiso, módulo y `demo` si aún no usa la api) y su ícono en `app-shell.tsx`. El menú y los estados «Sin acceso», «Módulo desactivado» y «Datos de ejemplo» salen de ahí.
3. Si necesita un permiso nuevo, agrégalo en `packages/utils/src/permissions.ts` con su prueba. **No compares nombres de rol en las pantallas** (las reglas finas del equipo están en `lib/team.ts`).
4. Usa las piezas compartidas:

| Pieza | Para qué |
| ----- | -------- |
| `PageHeader` | Título, bajada y acciones |
| `DataTable` | Listados. Referencia: `equipo.tsx` |
| `ResourceView`, `Loading`, `ErrorState` | Carga, error con reintento y contenido (`useResource`, `usePaged`) |
| `Notice` | Éxito, aviso y error |
| `Modal` | Ventanas (`<dialog>` del navegador) |
| `FormField`, `SelectField`, `TextareaField`, `Checkbox`, `FieldGroup` | Campos |
| `SubmitButton` | Envío: deshabilitado hasta hidratar y mientras envía |
| `StatCard`, `StatusBadge`, `EmptyState` | Indicadores, estados con texto y sin datos |

## Formularios

react-hook-form + zod en `lib/validation.ts`, que refleja los DTO de la api. Los errores de la api van a su campo con `applyFormErrors()` (el mapa de códigos está en `lib/form-errors.ts`). Un grupo de casillas con lista de valores usa `useController` (ver `team/access-fields.tsx`): con `register` y una sola casilla el valor no es una lista.

## CSP

Solo en el build de producción (Vite en desarrollo inserta scripts sin nonce). `script-src 'self' 'nonce-…'`, sin `unsafe-inline` ni `unsafe-eval`. Por eso:

- Sin `style={…}`, `<style>` ni librerías que inyecten estilos (el `Dialog` de Radix lo hace).
- Zod va con `jitless` (se configura en `lib/validation.ts`): los esquemas se declaran ahí.
- El origen de imágenes públicas sale de `VITE_APP_URL` (`media.<dominio>`), que se fija al compilar. `img-src` admite además `blob:`, para la vista previa antes de subir una imagen.
- `'wasm-unsafe-eval'` existe solo para el lector de códigos con la cámara, cuyo `.wasm` se sirve desde el propio origen. La cámara necesita además `camera=(self)` en `Permissions-Policy` (Caddyfile).

## Pruebas de punta a punta

`e2e/*.e2e.ts`, con `pnpm test:web` contra el stack de producción local ([cómo correrlas](../../CONTRIBUTING.md#pruebas-de-punta-a-punta)). Importa `test` de `e2e/support/test.ts`: falla si una pantalla rompe la CSP o lanza un error.

## Reglas

- Textos en español de Chile. Código en inglés.
- Montos con `formatClp()`; reglas de negocio desde `@app/utils`, nunca reescritas aquí.
- Colores solo con los tokens (`bg-card`, `text-primary`, `bg-warning-surface`). Para cambiar la marca, edita `--primary` y `--ring`.
- Cada pantalla debe funcionar a 360 px sin desplazamiento horizontal de la página y poder usarse con teclado.
- Los formularios llevan `method="post"`, para que nada llegue a la URL si se envían antes de cargar la aplicación.
- Ocultar un botón no protege nada: la api es la que autoriza.

## Pendiente

Pruebas de componentes, y el cambio de cajero y el PIN de autorización (fase 4).
