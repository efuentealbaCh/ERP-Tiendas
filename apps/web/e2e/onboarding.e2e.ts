/**
 * El alta de un negocio de punta a punta (T1.13): el operador lo crea, el dueño
 * acepta la invitación del correo, crea su local y sus módulos, invita a un
 * cajero y el cajero entra. Al final, el dueño entra con su PIN y solo puede
 * consultar la gestión del negocio (D5).
 */
import type { MeResponse, StoreDto } from '@app/types';
import type { Locator, Page } from '@playwright/test';
import {
  createOperator,
  emailedLink,
  newPassword,
  newRunId,
} from './support/stack';
import { expect, test } from './support/test';

const field = (scope: Page | Locator, label: string) =>
  scope.getByLabel(label, { exact: true });
const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true });
const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true });
const sections = (page: Page) =>
  page.getByRole('navigation', { name: 'Secciones' }).getByRole('link');

async function signIn(page: Page, email: string, password: string) {
  await field(page, 'Correo').fill(email);
  await field(page, 'Clave').fill(password);
  await button(page, 'Entrar').click();
}

/**
 * Llama a la api desde la página, con sus cookies y su origen: el cambio de
 * cajero todavía no tiene pantalla (llega con `/caja`).
 */
function callApi<T>(page: Page, method: string, path: string, body?: unknown) {
  return page.evaluate(
    async (request) => {
      const response = await fetch(`/api${request.path}`, {
        method: request.method,
        headers: request.body ? { 'content-type': 'application/json' } : {},
        body: request.body ? JSON.stringify(request.body) : undefined,
      });
      return { status: response.status, body: await response.json() };
    },
    { method, path, body },
  ) as Promise<{ status: number; body: T }>;
}

const fitsTheScreen = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** Nombre y clave nueva: activar al operador o aceptar una invitación. */
async function fillNewAccount(page: Page, name: string, password: string) {
  await field(page, 'Tu nombre').fill(name);
  await field(page, 'Clave nueva').fill(password);
  await field(page, 'Repite la clave').fill(password);
}

test('the operator creates a business, the owner invites a cashier and the cashier signs in', async ({
  newPerson,
}) => {
  const run = newRunId();
  const business = `Almacén E2E ${run}`;
  const store = 'Local Centro';
  const operator = {
    email: `e2e-operador-${run}@example.com`,
    password: newPassword(),
  };
  const owner = {
    email: `e2e-duena-${run}@example.com`,
    password: newPassword(),
  };
  const cashier = {
    email: `e2e-cajero-${run}@example.com`,
    password: newPassword(),
  };

  const operatorPage = await newPerson();
  await test.step('the operator activates the account and signs in', async () => {
    await createOperator(operator.email);
    await operatorPage.goto(await emailedLink(operator.email, 'recuperar'));
    await expect(heading(operatorPage, 'Activar tu cuenta')).toBeVisible();
    await fillNewAccount(operatorPage, 'Olga Operadora', operator.password);
    await button(operatorPage, 'Guardar la clave').click();
    await expect(heading(operatorPage, 'Clave guardada')).toBeVisible();

    await operatorPage.goto('/ingresar');
    await signIn(operatorPage, operator.email, operator.password);
    await expect(operatorPage).toHaveURL('/plataforma');
  });

  await test.step('the operator creates the business', async () => {
    await button(operatorPage, 'Crear negocio').click();
    const dialog = operatorPage.getByRole('dialog');
    await field(dialog, 'Nombre del negocio').fill(business);
    await field(dialog, 'Correo del dueño').fill(owner.email);
    await button(dialog, 'Crear e invitar').click();
    await expect(
      operatorPage.getByText(`Enviamos la invitación a ${owner.email}`),
    ).toBeVisible();
  });

  const ownerPage = await newPerson();
  await test.step('the owner accepts the emailed invitation', async () => {
    await ownerPage.goto(await emailedLink(owner.email, 'invitacion'));
    await expect(
      ownerPage.getByText(`Te invitaron a ${business}.`),
    ).toBeVisible();
    await fillNewAccount(ownerPage, 'Diana Dueña', owner.password);
    await button(ownerPage, 'Crear mi cuenta').click();
    // Sin locales, el primer ingreso cae en la bienvenida (D7).
    await expect(ownerPage).toHaveURL('/ajustes');
    await expect(heading(ownerPage, `Bienvenido a ${business}`)).toBeVisible();
  });

  await test.step('the owner creates a store and turns modules on', async () => {
    await field(ownerPage, 'Nombre del local').fill(store);
    await button(ownerPage, 'Crear local').click();
    await expect(
      ownerPage.getByText(`Listo: «${store}» quedó creado.`),
    ).toBeVisible();
    for (const module of ['Inventario', 'Caja']) {
      await ownerPage
        .getByRole('checkbox', { name: new RegExp(`^${module}`) })
        .click();
      await expect(ownerPage.getByText(`${module}: activado.`)).toBeVisible();
    }
    await ownerPage
      .getByRole('link', { name: 'Terminar e ir al inicio' })
      .click();
    await expect(ownerPage).toHaveURL('/inicio');
    await expect(sections(ownerPage).filter({ hasText: 'Caja' })).toHaveCount(
      1,
    );
    // El módulo que no se activó no aparece.
    await expect(sections(ownerPage).filter({ hasText: 'Agenda' })).toHaveCount(
      0,
    );
  });

  await test.step('the owner invites a cashier', async () => {
    await ownerPage.goto('/equipo');
    await expect(heading(ownerPage, 'Equipo')).toBeVisible();
    await button(ownerPage, 'Invitar persona').click();
    const dialog = ownerPage.getByRole('dialog');
    await field(dialog, 'Correo').fill(cashier.email);
    await dialog.getByRole('checkbox', { name: /^Cajero/ }).check();
    await dialog
      .getByRole('checkbox', { name: /^Todos los locales/ })
      .uncheck();
    await dialog.getByRole('checkbox', { name: store }).check();
    await button(dialog, 'Enviar invitación').click();
    await expect(
      ownerPage.getByText(`Enviamos la invitación a ${cashier.email}.`),
    ).toBeVisible();
  });

  const cashierPage = await newPerson();
  await test.step('the cashier accepts the invitation', async () => {
    await cashierPage.goto(await emailedLink(cashier.email, 'invitacion'));
    await expect(
      cashierPage.getByText(`Te invitaron a ${business}.`),
    ).toBeVisible();
    await fillNewAccount(cashierPage, 'Carlos Cajero', cashier.password);
    await button(cashierPage, 'Crear mi cuenta').click();
    await expect(cashierPage).toHaveURL('/inicio');
    // El token del enlace no queda en la dirección.
    expect(cashierPage.url()).not.toContain('token');
  });

  await test.step('the cashier signs out and signs in with the new password', async () => {
    await button(cashierPage, 'Cuenta de Carlos Cajero').click();
    await cashierPage.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    await expect(cashierPage).toHaveURL('/ingresar');
    await signIn(cashierPage, cashier.email, cashier.password);
    await expect(cashierPage).toHaveURL('/inicio');
    // El navegador guardó la cookie de sesión de Better Auth con sus atributos de seguridad.
    const cookies = await cashierPage.context().cookies();
    expect(
      cookies.find(({ name }) => name === '__Secure-better-auth.session_token'),
    ).toMatchObject({
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
    });
    // Todos los roles ven el catálogo (fase 2), aunque no lo cambien.
    await expect(sections(cashierPage)).toHaveText([
      'Inicio',
      'Caja',
      'Catálogo',
      'Clientes',
    ]);
    await cashierPage.goto('/equipo');
    await expect(
      cashierPage.getByText('Tu rol no permite ver esta sección.'),
    ).toBeVisible();
    // Sin la cookie de sesión, vuelve a pedir ingreso.
    await cashierPage
      .context()
      .clearCookies({ name: '__Secure-better-auth.session_token' });
    await cashierPage.goto('/equipo');
    await expect(cashierPage).toHaveURL('/ingresar?next=%2Fequipo');
  });

  await test.step('the owner sees the cashier in the team', async () => {
    await ownerPage.reload();
    await expect(
      ownerPage.getByRole('cell', { name: /Carlos Cajero/ }).first(),
    ).toBeVisible();
  });

  await test.step('with a PIN the owner can only consult the settings; the team needs the account', async () => {
    const pin = '8642';
    await ownerPage.goto('/cuenta');
    await field(ownerPage, 'PIN nuevo').fill(pin);
    await field(ownerPage, 'Repite el PIN').fill(pin);
    await field(ownerPage, 'Tu clave de la cuenta').fill(owner.password);
    await button(ownerPage, 'Guardar PIN').click();
    await expect(
      ownerPage.getByText(`Guardamos tu PIN de ${store}.`),
    ).toBeVisible();

    const me = await callApi<MeResponse>(ownerPage, 'GET', '/auth/me');
    const { businessId, membershipId } = me.body.memberships[0]!;
    const base = `/businesses/${businessId}`;
    const stores = await callApi<StoreDto[]>(
      ownerPage,
      'GET',
      `${base}/stores`,
    );
    const storeId = stores.body[0]!.id;
    const invitation = (email: string, role: string) => ({
      email,
      roles: [role],
      storeIds: [storeId],
    });
    // Una invitación pendiente: con el cajero activo ya no se ve.
    const pending = `e2e-pendiente-${run}@example.com`;
    const sent = await callApi(
      ownerPage,
      'POST',
      `${base}/invitations`,
      invitation(pending, 'cashier'),
    );
    expect(sent.status).toBe(201);
    const entered = await callApi(
      ownerPage,
      'POST',
      `${base}/stores/${storeId}/cashier`,
      { membershipId, pin },
    );
    expect(entered.status).toBe(200);

    await ownerPage.setViewportSize({ width: 360, height: 740 });
    await ownerPage.goto('/equipo');
    await expect(ownerPage.getByText('Hay un cajero activo.')).toBeVisible();
    // Leer el equipo y las invitaciones también exige la cuenta (2026-12-09).
    await expect(
      ownerPage.getByText('se ve solo con tu cuenta', { exact: false }),
    ).toBeVisible();
    await expect(ownerPage.getByText(pending)).toHaveCount(0);
    await expect(button(ownerPage, 'Invitar persona')).toHaveCount(0);
    const teamRead = await callApi(ownerPage, 'GET', `${base}/members`);
    expect(teamRead).toMatchObject({
      status: 403,
      body: { code: 'ACCOUNT_REQUIRED' },
    });
    const invitationsRead = await callApi(
      ownerPage,
      'GET',
      `${base}/invitations`,
    );
    expect(invitationsRead.status).toBe(403);
    expect(await fitsTheScreen(ownerPage)).toBe(true);

    await ownerPage.goto('/ajustes');
    await expect(ownerPage.getByText('Hay un cajero activo.')).toBeVisible();
    await expect(button(ownerPage, 'Guardar datos')).toBeDisabled();
    await expect(button(ownerPage, 'Agregar local')).toBeDisabled();
    await button(ownerPage, `Acciones de ${store}`).click();
    for (const name of ['Editar', 'Desactivar']) {
      await expect(
        ownerPage.getByRole('menuitem', { name, exact: true }),
      ).toBeDisabled();
    }
    await ownerPage.keyboard.press('Escape');
    await expect(
      ownerPage.getByRole('checkbox', { name: /^Caja/ }),
    ).toBeDisabled();
    expect(await fitsTheScreen(ownerPage)).toBe(true);

    // Aunque la pantalla no lo ofrezca, la api tampoco lo hace.
    const forced = await callApi(
      ownerPage,
      'POST',
      `${base}/invitations`,
      invitation(`e2e-intruso-${run}@example.com`, 'owner'),
    );
    expect(forced).toMatchObject({
      status: 403,
      body: { code: 'ACCOUNT_REQUIRED' },
    });
  });
});
