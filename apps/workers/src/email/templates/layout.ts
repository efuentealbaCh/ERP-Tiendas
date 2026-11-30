/**
 * La forma común de los correos: se escriben una vez como bloques y de ahí salen
 * la versión HTML, con cada dato escapado, y la de texto.
 */
export interface EmailContent {
  readonly subject: string;
  /** Párrafos antes del botón. */
  readonly paragraphs: readonly string[];
  readonly action: { readonly label: string; readonly url: string };
  /** Párrafos después del botón: plazo y qué hacer si no se esperaba. */
  readonly footer: readonly string[];
}

export interface RenderedEmail {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Sirve para el texto y para un atributo entre comillas. */
function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ENTITIES[character]!);
}

/** El instante en la hora de Chile, como `30-11-2026, 18:30`. */
export function formatDeadline(isoDateTime: string): string {
  return new Intl.DateTimeFormat('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(isoDateTime));
}

export function render(content: EmailContent): RenderedEmail {
  const { subject, paragraphs, action, footer } = content;
  const paragraph = (value: string) =>
    `<p style="margin:0 0 16px">${escapeHtml(value)}</p>`;
  const url = escapeHtml(action.url);

  return {
    // Un asunto es una sola línea.
    subject: subject.replace(/\s+/g, ' ').trim(),
    text: [...paragraphs, `${action.label}:\n${action.url}`, ...footer].join(
      '\n\n',
    ),
    html: [
      '<!doctype html>',
      '<html lang="es">',
      '<head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      '</head>',
      '<body style="font-family:system-ui,sans-serif;color:#111;line-height:1.5">',
      '<div style="max-width:32rem;margin:0 auto;padding:24px">',
      ...paragraphs.map(paragraph),
      `<p style="margin:24px 0"><a href="${url}" style="display:inline-block;padding:12px 20px;background:#1d4ed8;color:#fff;border-radius:6px;text-decoration:none">${escapeHtml(action.label)}</a></p>`,
      `<p style="margin:0 0 16px;word-break:break-all">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="${url}">${url}</a></p>`,
      ...footer.map(paragraph),
      '</div></body></html>',
    ].join('\n'),
  };
}
