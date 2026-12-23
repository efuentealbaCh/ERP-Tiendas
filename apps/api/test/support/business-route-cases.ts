/**
 * Los casos de aislamiento de las rutas de negocio. Cada ruta con política
 * `business` necesita aquí su entrada: sin ella `isolation-coverage.spec.ts`
 * falla, y `isolation.int-spec.ts` ejecuta cada una.
 *
 * Con eso se prueba, en cada ruta: otro negocio recibe 404; cada id ajeno de la
 * ruta, bajo el negocio propio, también; y la misma solicitud con ids propios
 * funciona, así el 404 se debe al id y no a otra cosa.
 */

/** Los ids de las cosas de un negocio que pueden viajar en una solicitud. */
export interface Ids {
  readonly storeId: string;
  /** Una cajera, con PIN en el local. */
  readonly membershipId: string;
  /** Una invitación pendiente. */
  readonly invitationId: string;
  /** Una categoría activa. */
  readonly categoryId: string;
  /** Un producto de esa categoría con `SHARED_BARCODE`. */
  readonly itemId: string;
  readonly customerId: string;
}

/**
 * Cada `:parámetro` de una ruta que es el id de algo de un negocio, con el
 * código que responde uno ajeno. Un parámetro nuevo se declara aquí.
 */
export const FOREIGN_PARAMS: Readonly<Record<keyof Ids, string>> = {
  storeId: 'STORE_NOT_FOUND',
  membershipId: 'MEMBER_NOT_FOUND',
  invitationId: 'INVITATION_NOT_FOUND',
  categoryId: 'CATEGORY_NOT_FOUND',
  itemId: 'ITEM_NOT_FOUND',
  customerId: 'CUSTOMER_NOT_FOUND',
};

/** Parámetros que no son ids de un negocio, con el valor que usan los casos. */
export const FIXED_PARAMS: Readonly<Record<string, string>> = {
  module: 'pos',
};

/** El PIN de la cajera de `Ids`. */
export const CASHIER_PIN = '2580';

/** Cada negocio tiene un producto con este código: la búsqueda debe dar el propio. */
export const SHARED_BARCODE = '7801234567894';

/** La clave de las cuentas de prueba (`PASSWORD` de `business-api.ts`). */
type Password = string;

export interface IsolationCase {
  /**
   * Un cuerpo válido, para las rutas que lo piden. Se envía como JSON; un
   * `Blob` viaja tal cual, con su tipo (rutas de imagen).
   */
  readonly body?: (ids: Ids, password: Password) => unknown;
  /**
   * Un id ajeno que viaja en el cuerpo. La guarda no puede descubrirlos: quien
   * agregue una ruta que reciba ids en el cuerpo debe declararlo.
   */
  readonly foreignInBody?: {
    readonly code: string;
    readonly body: (foreign: Ids) => unknown;
  };
  /** La cadena de consulta, para las rutas que la piden. */
  readonly query?: (ids: Ids) => Record<string, string>;
}

const BUSINESS = '/businesses/:businessId';
const STORE = `${BUSINESS}/stores/:storeId`;

const invitation = ({ storeId }: Ids) => ({
  email: 'invitada@ejemplo.cl',
  roles: ['cashier'],
  storeIds: [storeId],
});

const memberStores = ({ storeId }: Ids) => ({
  storeIds: [storeId],
  revision: 1,
});

/** Un PNG válido de 1 × 1. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const image = () => new Blob([TINY_PNG], { type: 'image/png' });

const enterAsCashier = ({ membershipId }: Ids) => ({
  membershipId,
  pin: CASHIER_PIN,
});

const newProduct = ({ categoryId }: Ids) => ({
  kind: 'product',
  name: 'Pan amasado',
  price: 1990,
  categoryId,
});

const productChanges = ({ categoryId }: Ids) => ({
  categoryId,
  name: 'Pan integral',
  revision: 1,
});

export const ISOLATION_CASES: Readonly<Record<string, IsolationCase>> = {
  [`GET ${BUSINESS}`]: {},
  [`PATCH ${BUSINESS}`]: {
    body: () => ({ name: 'Otro nombre', revision: 1 }),
  },
  [`PUT ${BUSINESS}/logo`]: { body: image },
  [`DELETE ${BUSINESS}/logo`]: {},
  [`PUT ${BUSINESS}/modules/:module`]: { body: () => ({ enabled: true }) },
  [`GET ${BUSINESS}/audit`]: {},
  [`GET ${BUSINESS}/stores`]: {},
  [`POST ${BUSINESS}/stores`]: { body: () => ({ name: 'Sucursal Sur' }) },
  [`PATCH ${STORE}`]: {
    body: () => ({ name: 'Casa Central', revision: 1 }),
  },
  [`GET ${BUSINESS}/members`]: {},
  [`PATCH ${BUSINESS}/members/:membershipId`]: {
    body: memberStores,
    foreignInBody: { code: 'STORE_NOT_FOUND', body: memberStores },
  },
  [`PUT ${STORE}/pin`]: {
    body: (_ids, password) => ({ pin: '1593', currentPassword: password }),
  },
  [`DELETE ${STORE}/members/:membershipId/pin`]: {},
  [`GET ${STORE}/cashiers`]: {},
  [`POST ${STORE}/cashier`]: {
    body: enterAsCashier,
    foreignInBody: { code: 'MEMBER_NOT_FOUND', body: enterAsCashier },
  },
  [`GET ${BUSINESS}/invitations`]: {},
  [`POST ${BUSINESS}/invitations`]: {
    body: invitation,
    foreignInBody: { code: 'STORE_NOT_FOUND', body: invitation },
  },
  [`POST ${BUSINESS}/invitations/:invitationId/resend`]: {},
  [`POST ${BUSINESS}/invitations/:invitationId/revoke`]: {},
  [`GET ${BUSINESS}/catalog/categories`]: {},
  [`POST ${BUSINESS}/catalog/categories`]: {
    body: () => ({ name: 'Bebidas' }),
  },
  [`PATCH ${BUSINESS}/catalog/categories/:categoryId`]: {
    body: () => ({ name: 'Panadería', revision: 1 }),
  },
  [`GET ${BUSINESS}/catalog/items`]: { query: () => ({ q: 'pan' }) },
  [`POST ${BUSINESS}/catalog/items`]: {
    body: newProduct,
    foreignInBody: { code: 'CATEGORY_NOT_FOUND', body: newProduct },
  },
  [`GET ${BUSINESS}/catalog/items/:itemId`]: {},
  [`PATCH ${BUSINESS}/catalog/items/:itemId`]: {
    body: productChanges,
    foreignInBody: { code: 'CATEGORY_NOT_FOUND', body: productChanges },
  },
  [`PUT ${BUSINESS}/catalog/items/:itemId/photo`]: { body: image },
  [`DELETE ${BUSINESS}/catalog/items/:itemId/photo`]: {},
  [`GET ${STORE}/catalog/items`]: {
    query: () => ({ barcode: SHARED_BARCODE }),
  },
  [`PUT ${STORE}/catalog/items/:itemId/price`]: {
    body: () => ({ price: 1500 }),
  },
  [`DELETE ${STORE}/catalog/items/:itemId/price`]: {},
  [`GET ${STORE}/dashboard`]: {},
  [`GET ${STORE}/dashboard/trade`]: { query: () => ({ days: '7' }) },
  [`GET ${STORE}/inventory`]: {},
  [`GET ${STORE}/inventory/summary`]: {},
  [`GET ${STORE}/sales`]: {},
  [`GET ${STORE}/appointments`]: {
    query: () => ({ from: '2026-06-09', days: '1' }),
  },
  [`GET ${BUSINESS}/customers`]: {},
  [`GET ${BUSINESS}/customers/summary`]: {},
  [`GET ${BUSINESS}/customers/:customerId`]: {},
  [`GET ${STORE}/catalog/lookup`]: {
    query: () => ({ code: SHARED_BARCODE }),
  },
};
