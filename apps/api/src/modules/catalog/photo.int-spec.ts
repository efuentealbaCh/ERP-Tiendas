/**
 * La foto de un ítem (diseño de la fase 2, 10.3), por HTTP contra PostgreSQL,
 * Valkey y Garage reales. Los controles comunes de las rutas de imagen (R4, R7)
 * se prueban con el logo en `businesses/logo.int-spec.ts`; aquí, lo propio.
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import {
  BusinessApi,
  type Browser,
  type TestBusiness,
} from '../../../test/support/business-api';
import { TINY_PNG } from '../../../test/support/business-route-cases';
import { startGarage, type TestGarage } from '../../../test/support/containers';

let api: BusinessApi;
let garage: TestGarage;
let s3: S3Client;

beforeAll(async () => {
  garage = await startGarage();
  api = await BusinessApi.start(garage.env);
  s3 = new S3Client({
    endpoint: garage.s3Url,
    region: 'garage',
    forcePathStyle: true,
    credentials: {
      accessKeyId: garage.mediaKey.id,
      secretAccessKey: garage.mediaKey.secret,
    },
  });
}, 120_000);

afterAll(async () => {
  s3?.destroy();
  await api?.stop();
  await garage?.container.stop();
});

const items = ({ id }: { id: string }) => `/businesses/${id}/catalog/items`;
const photoPath = (business: TestBusiness, itemId: string) =>
  `${items(business)}/${itemId}/photo`;
const image = (bytes: Uint8Array | string = TINY_PNG) =>
  new Blob([bytes], { type: 'image/png' });

/** Un negocio con un producto, y el navegador de la dueña. */
async function withProduct() {
  const business = await api.createBusiness();
  const owner = await api.signIn(business.owner);
  const { status, body } = await owner.post(items(business), {
    kind: 'product',
    name: 'Pan amasado',
    price: 1990,
  });
  expect(status).toBe(201);
  return { business, owner, itemId: body.id as string };
}

const upload = (client: Browser, business: TestBusiness, itemId: string) =>
  client.request('PUT', photoPath(business, itemId), image());

async function photoKeyOf(itemId: string): Promise<string | null> {
  const [row] = await api.sql<{ photo_key: string | null }>(
    'SELECT photo_key FROM catalog_items WHERE id = $1',
    [itemId],
  );
  return row!.photo_key;
}

/** Todo lo que hay en Garage bajo el prefijo de fotos del negocio. */
async function objectsOf(businessId: string): Promise<string[]> {
  const { Contents = [] } = await s3.send(
    new ListObjectsV2Command({
      Bucket: garage.mediaBucket,
      Prefix: `businesses/${businessId}/catalog/`,
    }),
  );
  return Contents.map((object) => object.Key!).sort();
}

const variantsOf = (key: string | null) =>
  [`${key}/1024.webp`, `${key}/256.webp`].sort();

const photoEntries = async (businessId: string) =>
  (await api.auditOf(businessId)).filter(
    (entry) => entry.action === 'catalog_item.photo_changed',
  );

describe('PUT …/catalog/items/:itemId/photo', () => {
  it('publishes the photo under a random key, without a new revision', async () => {
    const { business, owner, itemId } = await withProduct();

    const reply = await upload(owner, business, itemId);

    expect(reply.status).toBe(200);
    const key = await photoKeyOf(itemId);
    expect(key).toMatch(
      new RegExp(`^businesses/${business.id}/catalog/[A-Za-z0-9_-]{22}$`),
    );
    expect(reply.body).toMatchObject({
      id: itemId,
      revision: 1,
      photo: {
        thumbnailUrl: `https://media.erp.test/${key}/256.webp`,
        fullUrl: `https://media.erp.test/${key}/1024.webp`,
      },
    });
    expect(await objectsOf(business.id)).toEqual(variantsOf(key));
    const list = await owner.get(items(business));
    expect(list.body.items[0].photo).toEqual(reply.body.photo);
    // Un formulario abierto con la revisión anterior sigue guardando.
    const saved = await owner.patch(`${items(business)}/${itemId}`, {
      name: 'Pan amasado grande',
      revision: 1,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.photo).toEqual(reply.body.photo);
  });

  it('audits that there is a photo, without its key', async () => {
    const { business, owner, itemId } = await withProduct();

    await upload(owner, business, itemId);

    expect(await photoEntries(business.id)).toEqual([
      expect.objectContaining({
        store_id: null,
        acting_store_id: null,
        actor_user_id: business.owner.id,
        entity: 'catalog_item',
        entity_id: itemId,
        before: { hasPhoto: false },
        after: { hasPhoto: true },
      }),
    ]);
  });

  it('deletes the objects of the photo it replaces', async () => {
    const { business, owner, itemId } = await withProduct();
    await upload(owner, business, itemId);
    const first = await photoKeyOf(itemId);

    expect((await upload(owner, business, itemId)).status).toBe(200);

    const second = await photoKeyOf(itemId);
    expect(second).not.toBe(first);
    expect(await objectsOf(business.id)).toEqual(variantsOf(second));
    const entries = await photoEntries(business.id);
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({
      before: null,
      after: { hasPhoto: true },
    });
  });

  it('checks the item and the role before decoding anything (R8)', async () => {
    const { business, itemId } = await withProduct();
    const limited = await api.signIn(
      await api.createMember(business.id, ['manager'], [business.storeId]),
    );
    const owner = await api.signIn(business.owner);
    const before = await api.snapshot(business.id);
    // Bytes que no son una imagen: si se decodificaran, la respuesta sería 400.
    const junk = (client: Browser, id: string) =>
      client.request('PUT', photoPath(business, id), image('nada'));

    const missing = await junk(owner, '0193f1a2-0000-7000-8000-0000000000aa');
    const forbidden = await junk(limited, itemId);

    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('ITEM_NOT_FOUND');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.code).toBe('FORBIDDEN_ROLE');
    expect(await api.snapshot(business.id)).toEqual(before);
    expect(await objectsOf(business.id)).toEqual([]);
  });

  it('lets an owner change it with their PIN, and records the device’s store (D4)', async () => {
    const { business, itemId } = await withProduct();
    const device = await api.createMember(business.id, ['cashier'], [], 'Caja');
    const client = await api.signIn(device);
    await api.setActingCashier(
      device.id,
      business.id,
      business.storeId,
      business.owner.membershipId,
    );

    expect((await upload(client, business, itemId)).status).toBe(200);

    expect(await photoEntries(business.id)).toEqual([
      expect.objectContaining({
        actor_user_id: business.owner.id,
        acting_store_id: business.storeId,
      }),
    ]);
  });

  it('deletes what it uploaded when the database refuses the change', async () => {
    const { business, owner, itemId } = await withProduct();
    await upload(owner, business, itemId);
    const current = await photoKeyOf(itemId);
    const before = await api.snapshot(business.id);
    await api.sql(
      `CREATE FUNCTION refuse_photo() RETURNS trigger LANGUAGE plpgsql
       AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
    );
    await api.sql(
      `CREATE TRIGGER refuse_photo BEFORE UPDATE OF photo_key ON catalog_items
       FOR EACH ROW WHEN (OLD.id = '${itemId}')
       EXECUTE FUNCTION refuse_photo()`,
    );

    try {
      expect((await upload(owner, business, itemId)).status).toBe(500);
    } finally {
      await api.sql('DROP TRIGGER refuse_photo ON catalog_items');
      await api.sql('DROP FUNCTION refuse_photo()');
    }

    expect(await api.snapshot(business.id)).toEqual(before);
    expect(await objectsOf(business.id)).toEqual(variantsOf(current));
  });

  it('leaves one photo and no spare objects after two uploads at once', async () => {
    const { business, owner, itemId } = await withProduct();

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [upload(owner, business, itemId), upload(owner, business, itemId)],
    );

    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    expect(await objectsOf(business.id)).toEqual(
      variantsOf(await photoKeyOf(itemId)),
    );
    expect(await photoEntries(business.id)).toHaveLength(2);
  });

  it('keeps the photo of a deactivated item', async () => {
    const { business, owner, itemId } = await withProduct();
    await upload(owner, business, itemId);
    const key = await photoKeyOf(itemId);

    const off = await owner.patch(`${items(business)}/${itemId}`, {
      active: false,
      revision: 1,
    });

    expect(off.status).toBe(200);
    expect(off.body.photo).not.toBeNull();
    expect(await objectsOf(business.id)).toEqual(variantsOf(key));
  });
});

describe('DELETE …/catalog/items/:itemId/photo', () => {
  it('removes the photo and its objects, and audits it', async () => {
    const { business, owner, itemId } = await withProduct();
    await upload(owner, business, itemId);

    const reply = await owner.delete(photoPath(business, itemId));

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ photo: null, revision: 1 });
    expect(await photoKeyOf(itemId)).toBeNull();
    expect(await objectsOf(business.id)).toEqual([]);
    const entries = await photoEntries(business.id);
    expect(entries[1]).toMatchObject({
      before: { hasPhoto: true },
      after: { hasPhoto: false },
    });
  });

  it('neither changes nor audits anything without a photo', async () => {
    const { business, owner, itemId } = await withProduct();
    const before = await api.snapshot(business.id);

    const reply = await owner.delete(photoPath(business, itemId));

    expect(reply.status).toBe(200);
    expect(reply.body.photo).toBeNull();
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('is forbidden to a manager limited to some stores', async () => {
    const { business, owner, itemId } = await withProduct();
    await upload(owner, business, itemId);
    const limited = await api.signIn(
      await api.createMember(business.id, ['manager'], [business.storeId]),
    );
    const before = await api.snapshot(business.id);

    const reply = await limited.delete(photoPath(business, itemId));

    expect(reply.status).toBe(403);
    expect(reply.body.code).toBe('FORBIDDEN_ROLE');
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});
