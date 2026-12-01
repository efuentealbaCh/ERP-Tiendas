/**
 * `test` con una ventana por persona. Toda prueba falla, además, si alguna
 * pantalla rompe la CSP o lanza un error sin capturar.
 */
import { test as base, type Page } from '@playwright/test';

interface Fixtures {
  /** Abre un navegador aparte, con sus propias cookies. */
  newPerson: () => Promise<Page>;
}

export const test = base.extend<Fixtures>({
  newPerson: async ({ browser }, use) => {
    const problems: string[] = [];
    const closers: (() => Promise<void>)[] = [];

    await use(async () => {
      // En Playwright Test hereda las opciones de `use` (`baseURL` y demás).
      const context = await browser.newContext();
      closers.push(() => context.close());
      await context.exposeBinding('reportViolation', (_source, text) => {
        problems.push(`CSP: ${String(text)}`);
      });
      await context.addInitScript(() => {
        document.addEventListener('securitypolicyviolation', (event) => {
          (
            window as unknown as { reportViolation: (text: string) => void }
          ).reportViolation(
            `${location.pathname} ${event.violatedDirective} ${event.blockedURI}`,
          );
        });
      });
      context.on('page', (page) =>
        page.on('pageerror', (error) => problems.push(error.message)),
      );
      return context.newPage();
    });

    await Promise.all(closers.map((close) => close()));
    base.expect(problems, 'CSP violations and page errors').toEqual([]);
  },
});

export { expect } from '@playwright/test';
