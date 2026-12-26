# Web: guía de la aplicación

Todas las pantallas usan la api; no hay datos de ejemplo en el código (los de desarrollo salen del seed). Inventario, agenda y clientes son **de solo lectura** y la caja suma y calcula el vuelto, pero **no guarda la venta**: escribir llega con la fase de cada una. Las reglas generales están en el [CLAUDE.md](../../CLAUDE.md) de la raíz.

```bash
pnpm dev          # http://localhost:3100 (la api en :3000; APP_URL debe ser el origen de la web)
pnpm build && pnpm --filter @app/web start
```

## Estructura

| Carpeta                                | Contenido                                                                |
| -------------------------------------- | ------------------------------------------------------------------------ |
| `app/routes/`                          | Una ruta por archivo, con nombres en español                             |
| `app/components/ui/`                   | Componentes de shadcn. Se agregan con su CLI                             |
| `app/components/layout/`               | Marco con menú, selector de local, búsqueda (Ctrl K) y marco sin sesión  |
| `app/components/shared/`               | Piezas reutilizables del ERP                                             |
| `app/components/{auth,team,settings}/` | Piezas de un área                                                        |
| `app/hooks/`                           | Datos y estado de interfaz                                               |
| `app/lib/`                             | Cliente de la api, sesión, negocio activo y lógica con pruebas de vitest |
| `app/start.ts`                         | Middleware del servidor: CSP con un nonce por solicitud                  |
| `app/styles/globals.css`               | Tokens del tema                                                          |

`app/routeTree.gen.ts` se genera con `pnpm dev` o `pnpm build`: no se edita, pero sí se sube a git.

## Rutas

| Ruta                                                                                                | Pantalla                                                                                                  | Render   |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------- |
| `/`                                                                                                 | Portada pública                                                                                           | Servidor |
| `/ingresar`, `/invitacion`, `/recuperar`                                                            | Acceso. No hay registro público. Los enlaces de correo llevan `#token=…`                                  | Servidor |
| `/plataforma`                                                                                       | Operador                                                                                                  | Cliente  |
| `/equipo`, `/auditoria`, `/ajustes`, `/cuenta`                                                      | Aplicación del negocio (`routes/_app/`), conectada                                                        | Cliente  |
| `/catalogo`, `/catalogo/nuevo?tipo=producto\|servicio`, `/catalogo/$itemId`, `/catalogo/categorias` | Productos, servicios y categorías, conectada. Qué puede cambiar cada persona sale de `useCatalogAccess()` | Cliente  |
| `/inicio`                                                                                           | Cifras de hoy según el rol y los módulos, y «Ventas y compras» para dueño y administrador, conectada      | Cliente  |
| `/inicio/ventas-y-compras`                                                                          | Ventas y compras por día o por semana, en una tabla que se ordena. Requiere `reports.view`                | Cliente  |
| `/inventario`, `/agenda`, `/clientes`                                                               | Existencias, citas y clientes con su cuenta. Solo lectura                                                 | Cliente  |
| `/caja`                                                                                             | Venta con lector o teclado y cálculo del vuelto. No guarda                                                | Cliente  |
| `/healthz`                                                                                          | Señal de vida del contenedor                                                                              | Servidor |

## Sesión y api

- La api se llama **solo** con `api.request()` (`lib/api.ts`). Los errores son `ApiError`: decide por `code` y muestra `message`.
- Ante `UNAUTHENTICATED` renueva con el candado `erp-refresh` (Web Locks, entre pestañas). No renueva en `login`, `logout`, `refresh`, invitaciones ni recuperación; sí en `/auth/me` y `/auth/password`. Una solicitud que rote el token usa `sessionLock: true`.
- Solo un 401 de la renovación cierra la sesión: con un 429, un 5xx o sin red la persona sigue dentro.
- Una pantalla con sesión va bajo `_app/` o envuelta en `RequireSession`. `next` pasa siempre por `safeNext()`.
- Negocio, local, roles y módulos: `useBusiness()`. Rutas: `businessPath()` (`lib/business-path.ts`). En `localStorage` solo van ids (`lib/selection.ts`). `/cuenta` usa `useOptionalBusiness()` porque el operador no tiene negocio.
- Con un cajero activo los roles ya son los del cajero. La pantalla para cambiarlo llega con `/caja` (fase 4).
- Con `readOnly` (negocio suspendido) los botones que escriben van deshabilitados.

## Crear una pantalla

1. Crea `app/routes/_app/<ruta>.tsx`.
2. Agrega su entrada en `app/lib/navigation.ts` (ruta, texto, permiso y módulo) y su ícono en `components/layout/nav-icons.ts`. El menú, la búsqueda y los estados «Sin acceso» y «Módulo desactivado» salen de ahí.
3. Si necesita un permiso nuevo, agrégalo en `packages/utils/src/permissions.ts` con su prueba. **No compares nombres de rol en las pantallas** (las reglas finas del equipo están en `lib/team.ts`).
4. Usa las piezas compartidas:

| Pieza                                                                   | Para qué                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PageHeader`, `Section`                                                 | Título y acciones, y bloques con título. Una pantalla que cuelga de otra pasa `parents` y muestra el rastro (`Catálogo › Lácteos › Mantequilla`)                                                                                                                                                                                                                 |
| `DataTable` con `ROW_ACTION`                                            | Listados. La acción principal de la fila lleva `ROW_ACTION` y `data-row-action`, y toda la fila la ejecuta. Referencia: `catalogo.index.tsx`. Con orden y fila de total: `inicio.ventas-y-compras.tsx`                                                                                                                                                           |
| `menu` de `DataTable`, `ItemMenu`, `RowMenu`                            | Todo elemento de una lista tiene menú contextual. `menu` pone las mismas acciones en el «⋯» y en el clic derecho; fuera de una tabla, `ItemMenu` envuelve el elemento. Las acciones se arman con `lib/item-actions.ts`, y las que un elemento repite en varias pantallas, con `useItemActions()`. Una acción que escribe va con `disabled`, no se oculta el menú |
| `ConfirmDialog`                                                         | Confirmación de lo que no se deshace                                                                                                                                                                                                                                                                                                                             |
| `Toolbar`, `SearchField`, `FilterMenu`, `Segmented`, `ClearFilters`     | Búsqueda y filtros. Su valor vive en la URL (`validateSearch`)                                                                                                                                                                                                                                                                                                   |
| `ResourceView`, `PagedView`, `ListSkeleton`, `ErrorState`, `EmptyState` | Carga, error con reintento, vacío y contenido (`useResource`, `usePaged`)                                                                                                                                                                                                                                                                                        |
| `toast()`                                                               | Resultado de una acción que ya terminó                                                                                                                                                                                                                                                                                                                           |
| `Notice`                                                                | Estado que sigue vigente en la pantalla                                                                                                                                                                                                                                                                                                                          |
| `Modal`, `FormActions`                                                  | Ventanas (`<dialog>` del navegador) y sus botones. El foco parte en el campo con `data-autofocus` o en la ventana, y al cerrar vuelve a quien la abrió (`hooks/use-dialog.ts`)                                                                                                                                                                                   |
| `FormField`, `SelectField`, `TextareaField`, `Checkbox`, `FieldGroup`   | Campos                                                                                                                                                                                                                                                                                                                                                           |
| `SubmitButton`                                                          | Envío: deshabilitado hasta hidratar y mientras envía                                                                                                                                                                                                                                                                                                             |
| `Change`                                                                | Cuánto cambió un monto, junto a su cifra (`↓ 45 %`). Con qué se compara se dice una sola vez en la pantalla                                                                                                                                                                                                                                                      |
| `Stats`, `Stat`, `StatusBadge`, `Facts`, `PriceTag`                     | Cifras, estados con texto, pares de dato y valor, y el precio                                                                                                                                                                                                                                                                                                    |

`useResource` con `cache: true` y `usePaged` guardan la última respuesta en memoria (`lib/cache.ts`): al volver a una pantalla se ve de inmediato mientras se actualiza. Nunca lo actives en lo que llena un formulario: editar sobre una revisión vieja termina en conflicto. Un menú de Radix, desplegable o contextual, no se usa dentro de `Modal`: su portal queda detrás del `<dialog>`; para elegir, ahí va `SelectField`.

## Diseño

Quien usa esto atiende gente de pie, con un lector en la mano o desde el teléfono. El precio y el nombre mandan; el resto se queda en segundo plano.

- Un marco gris verdoso y **una sola hoja blanca** con el contenido. No hay tarjetas dentro de la hoja: los bloques se separan con espacio y título, sin líneas. La única línea es la de la barra inferior del teléfono, que es fija sobre el contenido.
- El verde (`--primary`) es la acción principal y la selección. El amarillo del fleje (`--tag`) es solo para el precio, con `PriceTag`. Los `--swatch-*` son fondos de ítems sin foto y no significan nada.
- Un estado habitual no lleva insignia: se marca la excepción («Inactivo», «Bajo el mínimo»).
- Una acción principal por pantalla; las demás van en el menú de la fila o de la cabecera.
- En la caja, el foco vuelve siempre al buscador (`closeToSearch()` al cerrar una ventana): si queda en un botón, el Enter del lector lo aprieta.
- Cada dato aparece una vez y con el mismo texto en toda la aplicación. El local se elige solo en la barra lateral.
- Mientras carga se muestra un esqueleto del mismo alto que el contenido, para que nada salte. No hay animaciones continuas y las transiciones duran entre 100 y 300 ms.

## Formularios

react-hook-form + zod en `lib/validation.ts`, que refleja los DTO de la api. Los errores de la api van a su campo con `applyFormErrors()` (el mapa de códigos está en `lib/form-errors.ts`). Un grupo de casillas con lista de valores usa `useController` (ver `team/access-fields.tsx`): con `register` y una sola casilla el valor no es una lista.

## CSP

Solo en el build de producción (Vite en desarrollo inserta scripts sin nonce). `script-src 'self' 'nonce-…'`, sin `unsafe-inline` ni `unsafe-eval`. Por eso:

- Sin `style={…}`, `<style>` ni librerías que inyecten estilos (el `Dialog` de Radix lo hace; `DropdownMenu` y `Tooltip` funcionan, y `ContextMenu` solo con `modal={false}`).
- Zod va con `jitless` (se configura en `lib/validation.ts`): los esquemas se declaran ahí.
- El origen de imágenes públicas sale de `VITE_APP_URL` (`media.<dominio>`), que se fija al compilar. `img-src` admite además `blob:`, para la vista previa antes de subir una imagen.
- `'wasm-unsafe-eval'` existe solo para el lector de códigos con la cámara, cuyo `.wasm` se sirve desde el propio origen. La cámara necesita además `camera=(self)` en `Permissions-Policy` (Caddyfile).

## Pruebas de punta a punta

`e2e/*.e2e.ts`, con `pnpm test:web` contra el stack de producción local ([cómo correrlas](../../CONTRIBUTING.md#pruebas-de-punta-a-punta)). Importa `test` de `e2e/support/test.ts`: falla si una pantalla rompe la CSP o lanza un error.

## Reglas

- Textos en español de Chile. Código en inglés.
- Montos con `formatClp()`; reglas de negocio desde `@app/utils`, nunca reescritas aquí.
- Colores solo con los tokens (`bg-card`, `text-primary`, `bg-warning-surface`). Solo hay modo claro. Para cambiar la marca, edita `--primary` y `--ring`.
- Cada pantalla debe funcionar a 360 px sin desplazamiento horizontal de la página y poder usarse con teclado.
- Los formularios llevan `method="post"`, para que nada llegue a la URL si se envían antes de cargar la aplicación.
- Ocultar un botón no protege nada: la api es la que autoriza.

## Pendiente

Pruebas de componentes, y el cambio de cajero y el PIN de autorización (fase 4).
