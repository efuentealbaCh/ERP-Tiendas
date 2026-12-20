import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
/**
 * El logo del negocio y, con él, las rutas de imagen (diseño de la fase 2, 10.3
 * y 10.5), por HTTP contra PostgreSQL, Valkey y Garage reales.
 */
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { PHOTO_MAX_BYTES } from '@app/types';
import { get as httpGet, request as httpRequest } from 'node:http';
import {
  APP_URL,
  BusinessApi,
  type TestBusiness,
  type TestUser,
} from '../../../test/support/business-api';
import { TINY_PNG } from '../../../test/support/business-route-cases';
import {
  pause,
  startGarage,
  unpause,
  type TestGarage,
} from '../../../test/support/containers';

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

const logoPath = ({ id }: { id: string }) => `/businesses/${id}/logo`;
const image = (bytes: Uint8Array | string = TINY_PNG, type = 'image/png') =>
  new Blob([bytes], { type });

async function upload(business: TestBusiness, body = image()) {
  const owner = await api.signIn(business.owner);
  return owner.request('PUT', logoPath(business), body);
}

async function logoKeyOf(businessId: string): Promise<string | null> {
  const [row] = await api.sql<{ logo_key: string | null }>(
    'SELECT logo_key FROM businesses WHERE id = $1',
    [businessId],
  );
  return row!.logo_key;
}

/** Todo lo que hay en Garage bajo el prefijo de logos del negocio. */
async function objectsOf(businessId: string): Promise<string[]> {
  const { Contents = [] } = await s3.send(
    new ListObjectsV2Command({
      Bucket: garage.mediaBucket,
      Prefix: `businesses/${businessId}/logo/`,
    }),
  );
  return Contents.map((object) => object.Key!).sort();
}

const variantsOf = (key: string | null) =>
  [`${key}/1024.webp`, `${key}/256.webp`].sort();

/** Lectura anónima, como la del navegador a través de Caddy. */
function servedAs(key: string) {
  return new Promise<{ status: number; type: string | undefined }>(
    (resolve, reject) => {
      httpGet(
        `${garage.webUrl}/${key}`,
        { headers: { host: `${garage.mediaBucket}.web.garage.localhost` } },
        (response) => {
          response.resume();
          resolve({
            status: response.statusCode!,
            type: response.headers['content-type'],
          });
        },
      ).on('error', reject);
    },
  );
}

/**
 * Envía solo las cabeceras y unos pocos bytes, sin terminar nunca el cuerpo:
 * si la respuesta llega, la api contestó sin leerlo. Si espera el cuerpo, falla
 * por plazo.
 */
async function sendUnfinished(
  business: TestBusiness,
  user: TestUser | null,
  headers: Record<string, string>,
) {
  const cookie = user ? { cookie: await api.cookieOf(user) } : {};
  return new Promise<{ status: number; code: string }>((resolve, reject) => {
    const request = httpRequest(
      `${api.base}${logoPath(business)}`,
      {
        method: 'PUT',
        agent: false,
        headers: {
          origin: APP_URL,
          'x-forwarded-for': api.newIp(),
          'content-type': 'image/png',
          ...cookie,
          ...headers,
        },
      },
      (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (text += chunk));
        response.on('end', () => {
          clearTimeout(deadline);
          request.destroy();
          resolve({
            status: response.statusCode!,
            code: (JSON.parse(text) as { code: string }).code,
          });
        });
      },
    );
    const deadline = setTimeout(() => {
      request.destroy();
      reject(new Error('The api waited for the body before answering'));
    }, 5_000);
    request.on('error', (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    request.write(TINY_PNG.subarray(0, 8));
  });
}

const length = (bytes: number) => ({ 'content-length': String(bytes) });

describe('the body is read only after the checks (R4)', () => {
  let business: TestBusiness;
  let other: TestBusiness;
  let manager: TestUser;

  beforeAll(async () => {
    business = await api.createBusiness();
    other = await api.createBusiness();
    manager = await api.createMember(business.id, ['manager']);
  });

  it.each<
    [string, () => TestUser | null, Record<string, string>, number, string]
  >([
    ['without a session', () => null, length(1000), 401, 'UNAUTHENTICATED'],
    [
      'the owner of another business',
      () => other.owner,
      length(1000),
      404,
      'BUSINESS_NOT_FOUND',
    ],
    ['a manager', () => manager, length(1000), 403, 'FORBIDDEN_ROLE'],
    [
      'another origin',
      () => business.owner,
      { ...length(1000), origin: 'https://otro.sitio' },
      403,
      'ORIGIN_NOT_ALLOWED',
    ],
    [
      'no Content-Length',
      () => business.owner,
      { 'transfer-encoding': 'chunked' },
      400,
      'INVALID_REQUEST',
    ],
    [
      'one byte over the limit',
      () => business.owner,
      length(PHOTO_MAX_BYTES + 1),
      413,
      'PAYLOAD_TOO_LARGE',
    ],
    [
      'text/plain',
      () => business.owner,
      { ...length(1000), 'content-type': 'text/plain' },
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    ],
    [
      'multipart/form-data',
      () => business.owner,
      { ...length(1000), 'content-type': 'multipart/form-data; boundary=x' },
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    ],
    [
      'JSON',
      () => business.owner,
      { ...length(1000), 'content-type': 'application/json' },
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    ],
    [
      'a compressed body',
      () => business.owner,
      { ...length(1000), 'content-encoding': 'gzip' },
      415,
      'UNSUPPORTED_MEDIA_TYPE',
    ],
  ])(
    'answers %s without waiting for it',
    async (_case, user, headers, status, code) => {
      const before = await api.snapshot(business.id);

      expect(await sendUnfinished(business, user(), headers)).toEqual({
        status,
        code,
      });
      expect(await api.snapshot(business.id)).toEqual(before);
      expect(await objectsOf(business.id)).toEqual([]);
    },
  );
});

describe('PUT /businesses/:businessId/logo', () => {
  it.each([
    ['image/png', 'image/png'],
    // El tipo enviado solo abre la puerta: el formato lo dan los bytes.
    ['a PNG sent as image/webp', 'image/webp'],
  ])('publishes both variants of %s', async (_case, type) => {
    const business = await api.createBusiness();

    const reply = await upload(business, image(TINY_PNG, type));

    expect(reply.status).toBe(200);
    const key = await logoKeyOf(business.id);
    expect(reply.body).toMatchObject({
      id: business.id,
      logo: {
        thumbnailUrl: `https://media.erp.test/${key}/256.webp`,
        fullUrl: `https://media.erp.test/${key}/1024.webp`,
      },
    });
    for (const object of variantsOf(key)) {
      expect(await servedAs(object)).toEqual({
        status: 200,
        type: 'image/webp',
      });
    }
  });

  it('shows the logo to any member of the business', async () => {
    const business = await api.createBusiness();
    const { body } = await upload(business);
    const cashier = await api.signIn(
      await api.createMember(business.id, ['cashier']),
    );

    const reply = await cashier.get(`/businesses/${business.id}`);

    expect(reply.body.logo).toEqual(body.logo);
  });

  it('stores it under a random key, with nothing of the file name', async () => {
    const business = await api.createBusiness();
    const owner = await api.cookieOf(business.owner);

    const response = await fetch(`${api.base}${logoPath(business)}`, {
      method: 'PUT',
      headers: {
        origin: APP_URL,
        cookie: owner,
        'x-forwarded-for': api.newIp(),
        'content-disposition': 'attachment; filename="boleta-privada.png"',
      },
      body: image(),
    });

    expect(response.status).toBe(200);
    expect(await logoKeyOf(business.id)).toMatch(
      new RegExp(`^businesses/${business.id}/logo/[A-Za-z0-9_-]{22}$`),
    );
  });

  it('audits that there is a logo, without its key', async () => {
    const business = await api.createBusiness();

    await upload(business);

    expect(await api.auditOf(business.id)).toEqual([
      {
        store_id: null,
        acting_store_id: null,
        actor_kind: 'member',
        actor_user_id: business.owner.id,
        actor_name: 'Dueña',
        action: 'business.logo_changed',
        entity: 'business',
        entity_id: business.id,
        before: { hasLogo: false },
        after: { hasLogo: true },
        reason: null,
        request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      },
    ]);
  });

  it('does not bump the revision, so an open settings form still saves', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    expect((await upload(business)).body.revision).toBe(1);

    const saved = await owner.patch(`/businesses/${business.id}`, {
      name: 'Con logo',
      revision: 1,
    });
    expect(saved.status).toBe(200);
    expect(saved.body.logo).not.toBeNull();
  });

  it('deletes the objects of the logo it replaces', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const first = await logoKeyOf(business.id);

    const reply = await upload(business);

    expect(reply.status).toBe(200);
    const second = await logoKeyOf(business.id);
    expect(second).not.toBe(first);
    expect(await objectsOf(business.id)).toEqual(variantsOf(second));
    const audit = await api.auditOf(business.id);
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({
      action: 'business.logo_changed',
      before: null,
      after: { hasLogo: true },
    });
  });

  it('rejects HTML sent as image/jpeg and keeps everything as it was', async () => {
    const business = await api.createBusiness();
    const before = await api.snapshot(business.id);

    const reply = await upload(
      business,
      image('<html><script>alert(1)</script></html>', 'image/jpeg'),
    );

    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'INVALID_IMAGE',
      details: { reason: 'format' },
    });
    expect(await api.snapshot(business.id)).toEqual(before);
    expect(await objectsOf(business.id)).toEqual([]);
  });

  it('deletes what it uploaded when the database refuses the change', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const current = await logoKeyOf(business.id);
    const before = await api.snapshot(business.id);
    await api.sql(
      `CREATE FUNCTION refuse_logo() RETURNS trigger LANGUAGE plpgsql
       AS $$ BEGIN RAISE EXCEPTION 'refused by the test'; END $$`,
    );
    await api.sql(
      `CREATE TRIGGER refuse_logo BEFORE UPDATE OF logo_key ON businesses
       FOR EACH ROW WHEN (OLD.id = '${business.id}')
       EXECUTE FUNCTION refuse_logo()`,
    );

    try {
      expect((await upload(business)).status).toBe(500);
    } finally {
      await api.sql('DROP TRIGGER refuse_logo ON businesses');
      await api.sql('DROP FUNCTION refuse_logo()');
    }

    expect(await api.snapshot(business.id)).toEqual(before);
    expect(await objectsOf(business.id)).toEqual(variantsOf(current));
  });

  it('answers 503 and changes nothing while Garage does not respond', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const before = await api.snapshot(business.id);
    const owner = await api.signIn(business.owner);

    let reply;
    pause(garage.container);
    try {
      reply = await owner.request('PUT', logoPath(business), image());
    } finally {
      unpause(garage.container);
    }

    expect(reply.status).toBe(503);
    expect(reply.body).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });

  it('leaves one logo and no spare objects after two uploads at once', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);

    const replies = await api.whileBlocked(
      () =>
        api.sql('SELECT 1 FROM businesses WHERE id = $1 FOR UPDATE', [
          business.id,
        ]),
      () => [
        owner.request('PUT', logoPath(business), image()),
        owner.request('PUT', logoPath(business), image()),
      ],
    );

    expect(replies.map((reply) => reply.status)).toEqual([200, 200]);
    expect(await objectsOf(business.id)).toEqual(
      variantsOf(await logoKeyOf(business.id)),
    );
    expect(await api.auditOf(business.id)).toHaveLength(2);
  });
});

describe('DELETE /businesses/:businessId/logo', () => {
  it('removes the logo and its objects, and audits it', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const owner = await api.signIn(business.owner);

    const reply = await owner.delete(logoPath(business));

    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ logo: null, revision: 1 });
    expect(await logoKeyOf(business.id)).toBeNull();
    expect(await objectsOf(business.id)).toEqual([]);
    const audit = await api.auditOf(business.id);
    expect(audit).toHaveLength(2);
    expect(audit[1]).toMatchObject({
      action: 'business.logo_changed',
      before: { hasLogo: true },
      after: { hasLogo: false },
    });
  });

  it('neither changes nor audits anything without a logo', async () => {
    const business = await api.createBusiness();
    const owner = await api.signIn(business.owner);
    const before = await api.snapshot(business.id);

    const reply = await owner.delete(logoPath(business));

    expect(reply.status).toBe(200);
    expect(reply.body.logo).toBeNull();
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe.each(['PUT', 'DELETE'])('%s of the logo', (method) => {
  const body = () => (method === 'PUT' ? image() : undefined);

  it.each(['manager', 'cashier', 'stock', 'reception', 'professional'])(
    'is forbidden to the role %s',
    async (role) => {
      const business = await api.createBusiness();
      await upload(business);
      const member = await api.signIn(
        await api.createMember(business.id, [role]),
      );
      const before = await api.snapshot(business.id);

      const reply = await member.request(method, logoPath(business), body());

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'FORBIDDEN_ROLE' });
      expect(await api.snapshot(business.id)).toEqual(before);
    },
  );

  it('needs the account, even for an owner who entered with their PIN', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const owner = await api.signIn(business.owner);
    await api.setActingCashier(
      business.owner.id,
      business.id,
      business.storeId,
      business.owner.membershipId,
    );
    const before = await api.snapshot(business.id);

    const reply = await owner.request(method, logoPath(business), body());

    expect(reply.status).toBe(403);
    expect(reply.body).toMatchObject({ code: 'ACCOUNT_REQUIRED' });
    expect(await api.snapshot(business.id)).toEqual(before);
  });
});

describe('the photos limit (R7)', () => {
  // Bytes que no son una imagen: cuentan igual y no gastan CPU en codificar.
  const attempt = (business: TestBusiness, user: TestUser) =>
    api
      .signIn(user)
      .then((client) =>
        client.request('PUT', logoPath(business), image('nada')),
      );

  it('stops a person at 30 uploads in 15 minutes', async () => {
    const business = await api.createBusiness();
    for (let i = 0; i < 30; i++) {
      expect((await attempt(business, business.owner)).status).toBe(400);
    }

    const reply = await attempt(business, business.owner);

    expect(reply.status).toBe(429);
    expect(reply.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(Number(reply.headers.get('retry-after'))).toBeGreaterThan(60);
  });

  it('stops a business at 120 uploads an hour, whoever sends them', async () => {
    const business = await api.createBusiness();
    const owners = [business.owner];
    while (owners.length < 5) {
      owners.push(await api.createMember(business.id, ['owner']));
    }
    for (const owner of owners.slice(0, 4)) {
      for (let i = 0; i < 30; i++) {
        expect((await attempt(business, owner)).status).toBe(400);
      }
    }

    const reply = await attempt(business, owners[4]!);

    expect(reply.status).toBe(429);
    // La ventana es la del negocio, de una hora; la de la persona es de 15 min.
    expect(Number(reply.headers.get('retry-after'))).toBeGreaterThan(15 * 60);
  });

  it('shares the count of the business with the other photo routes', async () => {
    const business = await api.createBusiness();

    await attempt(business, business.owner);

    expect(
      await api.valkey.cli('KEYS', `throttle:*:business:${business.id}`),
    ).toContain(`throttle:photos:business:${business.id}`);
  });
});

describe('the platform', () => {
  it('does not receive the logo of a business', async () => {
    const business = await api.createBusiness();
    await upload(business);
    const operator = await api.signIn(await api.createOperator());

    const reply = await operator.get(`/platform/businesses/${business.id}`);

    expect(reply.status).toBe(200);
    expect(JSON.stringify(reply.body)).not.toContain('logo');
  });
});
