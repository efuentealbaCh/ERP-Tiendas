/**
 * El alta de un negocio de punta a punta (T1.13): el operador lo crea, el dueño
 * acepta la invitación del correo, crea su local y sus módulos, invita a un
 * cajero y el cajero entra.
 */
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
    await field(operatorPage, 'Nombre del negocio').fill(business);
    await field(operatorPage, 'Correo del dueño').fill(owner.email);
    await button(operatorPage, 'Crear e invitar').click();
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
    await dialog.getByRole('checkbox', { name: 'Cajero' }).check();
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
    await button(cashierPage, 'Cerrar sesión').click();
    await expect(cashierPage).toHaveURL('/ingresar');
    await signIn(cashierPage, cashier.email, cashier.password);
    await expect(cashierPage).toHaveURL('/inicio');
    // El navegador guardó la cookie de acceso con lo que exige su prefijo.
    const cookies = await cashierPage.context().cookies();
    expect(cookies.find(({ name }) => name === '__Host-erp_at')).toMatchObject({
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
    });
    await expect(sections(cashierPage)).toHaveText([
      'Inicio',
      'Caja',
      'Clientes',
    ]);
    // Sin la cookie de acceso, como al vencer: la web renueva la sesión sola.
    await cashierPage.context().clearCookies({ name: '__Host-erp_at' });
    await cashierPage.goto('/equipo');
    await expect(
      cashierPage.getByText('Tu rol no permite ver esta sección.'),
    ).toBeVisible();
  });

  await test.step('the owner sees the cashier in the team', async () => {
    await ownerPage.reload();
    await expect(
      ownerPage.getByRole('cell', { name: /Carlos Cajero/ }).first(),
    ).toBeVisible();
  });
});
