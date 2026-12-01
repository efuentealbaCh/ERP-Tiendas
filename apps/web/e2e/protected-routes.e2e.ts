/** Sin sesión no se ve ninguna pantalla protegida ni responde su api. */
import { expect, test } from './support/test';

for (const route of ['/equipo', '/ajustes', '/auditoria', '/cuenta']) {
  test(`${route} sends a visitor to sign in and back`, async ({
    newPerson,
  }) => {
    const page = await newPerson();

    await page.goto(route);

    await expect(page).toHaveURL(`/ingresar?next=${encodeURIComponent(route)}`);
    await expect(
      page.getByRole('heading', { name: 'Ingresar', exact: true }),
    ).toBeVisible();
  });
}

test('/plataforma sends a visitor to sign in', async ({ newPerson }) => {
  const page = await newPerson();

  await page.goto('/plataforma');

  await expect(page).toHaveURL(/\/ingresar\?next=%2Fplataforma$/);
});

test('the api answers 401 without a session', async ({ newPerson }) => {
  const page = await newPerson();
  await page.goto('/ingresar');

  // Desde el navegador: la fixture `request` (cliente de Node) cortó a veces
  // la conexión contra este stack (`ECONNRESET`).
  const reply = await page.evaluate(async () => {
    const response = await fetch('/api/businesses/not-a-business');
    return { status: response.status, body: await response.json() };
  });

  expect(reply).toMatchObject({
    status: 401,
    body: { code: 'UNAUTHENTICATED' },
  });
});
