import { describe, expect, it } from 'bun:test';
import { renderEmail } from '.';

const expiresAt = '2026-12-01T21:30:00.000Z';
const link = 'https://erp.test/invitacion#token=abc.def';

const invitation = {
  to: 'persona@ejemplo.cl',
  link,
  expiresAt,
  businessName: 'Minimarket El Roble',
  inviterName: 'Plataforma',
  roles: ['owner' as const, 'cashier' as const],
};

describe('invitation email', () => {
  const email = renderEmail('invitation', invitation);

  it('says who invites, to what, with which roles and until when', () => {
    expect(email.subject).toBe('Te invitaron a Minimarket El Roble');
    for (const body of [email.text, email.html]) {
      expect(body).toContain('Plataforma te invitó a Minimarket El Roble');
      expect(body).toContain('Dueño, Cajero');
      // En la hora de Chile.
      expect(body).toContain('01-12-2026, 18:30');
    }
    expect(email.text).toContain(`\n${link}\n`);
    expect(email.html).toContain(`href="${link}"`);
    expect(email.html).toContain('<html lang="es">');
  });

  it('escapes every value in the HTML and leaves the text as it is', () => {
    const hostile = renderEmail('invitation', {
      ...invitation,
      businessName: '<img src=x onerror=alert(1)> & "Cía"',
      inviterName: "</p><a href='https://evil.example'>O'Higgins</a>",
      link: 'https://erp.test/invitacion#token="><script>',
    });

    expect(hostile.html).not.toContain('<img');
    expect(hostile.html).not.toContain('<script');
    expect(hostile.html).not.toContain("<a href='https://evil");
    expect(hostile.html).toContain(
      '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Cía&quot;',
    );
    expect(hostile.html).toContain('O&#39;Higgins');
    expect(hostile.text).toContain('<img src=x onerror=alert(1)> & "Cía"');
  });

  it('keeps the subject on one line', () => {
    const hostile = renderEmail('invitation', {
      ...invitation,
      businessName: 'Uno\r\nBcc: otro@ejemplo.cl',
    });

    expect(hostile.subject).toBe('Te invitaron a Uno Bcc: otro@ejemplo.cl');
  });
});

describe('account emails', () => {
  const base = { to: 'persona@ejemplo.cl', link, expiresAt };

  it('greets the person who asked to reset the password', () => {
    const email = renderEmail('password-reset', {
      ...base,
      name: 'Ana <b>',
    });

    expect(email.subject).toBe('Cambia tu clave');
    expect(email.text).toContain('Hola, Ana <b>:');
    expect(email.html).toContain('Hola, Ana &lt;b&gt;:');
    expect(email.html).toContain(`href="${link}"`);
    expect(email.text).toContain('01-12-2026, 18:30');
    expect(email.text).toContain('puedes ignorar este correo');
  });

  it('invites an operator to activate the account', () => {
    const email = renderEmail('account-setup', base);

    expect(email.subject).toBe('Activa tu cuenta de operador');
    expect(email.text).toContain(link);
    expect(email.html).toContain(`href="${link}"`);
  });
});
