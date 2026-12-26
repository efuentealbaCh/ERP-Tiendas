/**
 * El catálogo de punta a punta (T2.7): el dueño crea un producto con un código
 * digitado como lo hace un lector, le sube una foto, lo encuentra por el código,
 * le fija un precio en su local y sube el logo del negocio. Las imágenes vuelven
 * por `media.` y la CSP de cada pantalla las deja pasar.
 */
import type { Locator, Page } from '@playwright/test';
import {
  createBusiness,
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

/** PNG de 48 × 48: la api lo convierte a WebP y lo publica en `media.`. */
const PHOTO = {
  name: 'foto.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAOklEQVRYw+3OQQ0AAAgEoItjJrMbxhbOBxsByHS9EiEhISEhISEhISEhISEhISEhISEhISEhISGhOwuNHE61/zJUIgAAAABJRU5ErkJggg==',
    'base64',
  ),
};

/** Elige el archivo en el selector que abre el botón, como lo haría alguien. */
async function chooseImage(page: Page, trigger: Locator) {
  const chooser = page.waitForEvent('filechooser');
  await trigger.click();
  await (await chooser).setFiles(PHOTO);
}

/** La imagen terminó de cargar desde su URL (no basta con que exista la etiqueta). */
async function expectLoaded(image: Locator) {
  await expect(image).toHaveAttribute('src', /^https:\/\/media\.localhost\//);
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => element.naturalWidth),
    )
    .toBeGreaterThan(0);
}

test('the owner builds the catalog: product with code and photo, store price and logo', async ({
  newPerson,
}) => {
  const run = newRunId();
  const business = `Almacén Catálogo E2E ${run}`;
  const store = 'Local Centro';
  const product = 'Leche entera 1 L';
  // EAN-13 con su dígito verificador; el negocio es nuevo en cada ejecución.
  const code = '7801234567894';
  const owner = {
    email: `e2e-catalogo-${run}@example.com`,
    password: newPassword(),
  };

  const page = await newPerson();
  await test.step('the owner accepts the invitation and creates a store', async () => {
    const operator = `e2e-operador-catalogo-${run}@example.com`;
    await createOperator(operator);
    await createBusiness(business, owner.email, operator);
    await page.goto(await emailedLink(owner.email, 'invitacion'));
    await field(page, 'Tu nombre').fill('Diana Dueña');
    await field(page, 'Clave nueva').fill(owner.password);
    await field(page, 'Repite la clave').fill(owner.password);
    await button(page, 'Crear mi cuenta').click();
    await expect(page).toHaveURL('/ajustes');
    await field(page, 'Nombre del local').fill(store);
    await button(page, 'Crear local').click();
    await expect(
      page.getByText(`Listo: «${store}» quedó creado.`),
    ).toBeVisible();
  });

  await test.step('the owner uploads the business logo', async () => {
    // La bienvenida no muestra el logo: aparece en Ajustes cuando hay un local.
    await page.goto('/ajustes');
    await expect(page.getByRole('img', { name: 'Sin logo' })).toBeVisible();
    await chooseImage(page, button(page, 'Subir logo'));
    await expect(
      page.getByRole('img', { name: 'Vista previa del logo elegido' }),
    ).toBeVisible();
    await button(page, 'Guardar logo').click();
    await expectLoaded(page.getByRole('img', { name: `Logo de ${business}` }));
    await expect(button(page, 'Cambiar logo')).toBeVisible();
  });

  await test.step('the owner creates a product with a scanned code', async () => {
    await page.goto('/catalogo');
    await expect(
      page.getByText('Todavía no hay productos ni servicios'),
    ).toBeVisible();
    await button(page, 'Nuevo').first().click();
    await page.getByRole('menuitem', { name: /^Producto/ }).click();
    await field(page, 'Nombre').fill(product);
    await field(page, 'Precio con IVA').fill('1290');
    // Un lector teclea la ráfaga y la cierra con Enter: agrega el código sin enviar.
    const codes = field(page, 'Códigos de barras (opcional)');
    await codes.fill(code);
    await codes.press('Enter');
    await expect(
      page.getByRole('list', { name: 'Códigos del producto' }),
    ).toHaveText(code);
    await button(page, 'Crear producto').click();
    await expect(page).toHaveURL(/\/catalogo\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { name: product })).toBeVisible();
  });

  await test.step('the owner adds a photo to the product', async () => {
    await expect(page.getByRole('img', { name: 'Sin foto' })).toBeVisible();
    await chooseImage(page, button(page, 'Subir foto'));
    await button(page, 'Guardar foto').click();
    await expectLoaded(page.getByRole('img', { name: product }));
  });

  await test.step('the owner sets a price for the store', async () => {
    await button(page, `Fijar el precio en ${store}`).click();
    const dialog = page.getByRole('dialog', { name: `Precio en ${store}` });
    const price = field(dialog, 'Precio con IVA');
    await expect(price).toBeFocused();
    await price.fill('1190');
    await button(dialog, 'Guardar precio').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('$1.190, precio del local')).toBeVisible();
  });

  await test.step('the product is found by its code, with the store price and photo', async () => {
    await page.goto('/catalogo');
    const search = field(page, 'Buscar en el catálogo');
    await search.fill(code);
    await search.press('Enter');
    const rows = page
      .getByRole('table', {
        name: 'Productos y servicios, en orden alfabético',
      })
      .getByRole('row')
      .filter({ has: page.getByRole('link') });
    await expect(rows).toHaveCount(1);
    await expect(rows).toContainText(product);
    await expect(rows).toContainText('$1.190');
    await expect(rows).toContainText('precio del local');
    await expectLoaded(rows.getByRole('img', { name: product }));
    // Otro código válido no lo encuentra: la búsqueda filtra por el código.
    await search.fill('96385074');
    await search.press('Enter');
    await expect(page.getByText('Nada coincide con la búsqueda')).toBeVisible();
  });
});
