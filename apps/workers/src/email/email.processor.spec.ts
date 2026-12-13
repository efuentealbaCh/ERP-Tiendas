import { describe, expect, it } from 'bun:test';
import { UnrecoverableError } from 'bullmq';
import { Effect } from 'effect';
import { processEmail, type EmailJobInput } from './email.processor';
import {
  MailerService,
  makeMailerService,
  type Mailer,
  type OutgoingEmail,
} from './mailer';

/** El procesador con ese transporte, como lo ejecuta el worker. */
const processorOf = (mailer: Mailer) => (job: EmailJobInput) =>
  Effect.runPromise(
    processEmail(job).pipe(
      Effect.provideService(MailerService, makeMailerService(mailer)),
    ),
  );

const job: EmailJobInput = {
  id: 'email-password_reset-0193f1a2',
  name: 'password-reset',
  data: {
    to: 'persona@ejemplo.cl',
    name: 'Persona',
    link: 'https://erp.test/recuperar#token=secreto-del-enlace',
    expiresAt: '2026-12-01T00:00:00.000Z',
  },
};

function setup(fail?: Error) {
  const sent: OutgoingEmail[] = [];
  const process = processorOf({
    send: async (email) => {
      if (fail) throw fail;
      sent.push(email);
    },
  });
  return { sent, process };
}

const failureOf = (running: Promise<void>) =>
  running.then(
    () => {
      throw new Error('Expected a failure');
    },
    (error: Error) => error,
  );

describe('email processor', () => {
  it('sends the rendered email to the address of the job', async () => {
    const { sent, process } = setup();

    await process(job);

    expect(sent).toEqual([
      {
        to: 'persona@ejemplo.cl',
        id: job.id!,
        subject: 'Cambia tu clave',
        text: expect.stringContaining('secreto-del-enlace'),
        html: expect.stringContaining('secreto-del-enlace'),
      },
    ]);
  });

  it('is safe to repeat: the same email, with the same id', async () => {
    const { sent, process } = setup();

    await process(job);
    await process(job);

    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual(sent[0]);
  });

  it.each<[string, Partial<EmailJobInput>]>([
    ['an unknown name', { name: 'otro' }],
    ['no data', { data: undefined }],
    ['no address', { data: { ...(job.data as object), to: undefined } }],
    [
      'a list of addresses',
      { data: { ...(job.data as object), to: 'a@x.cl, b@x.cl' } },
    ],
    [
      'a link that is not http',
      { data: { ...(job.data as object), link: 'javascript:alert(1)' } },
    ],
    ['no id', { id: undefined }],
  ])('fails without retries on %s, without the data', async (_case, change) => {
    const { sent, process } = setup();

    const error = await failureOf(process({ ...job, ...change }));

    expect(error).toBeInstanceOf(UnrecoverableError);
    expect(error.message).not.toContain('persona@ejemplo.cl');
    expect(error.message).not.toContain('secreto-del-enlace');
    expect(sent).toEqual([]);
  });

  it('retries an SMTP failure without repeating what the server said', async () => {
    // Así llegan los de nodemailer: el mensaje repite la dirección.
    const smtp = Object.assign(
      new Error('550 <persona@ejemplo.cl> secreto-del-enlace rejected'),
      {
        code: 'EENVELOPE',
        responseCode: 550,
        rejected: ['persona@ejemplo.cl'],
      },
    );
    const { process } = setup(smtp);

    const error = await failureOf(process(job));

    expect(error).not.toBeInstanceOf(UnrecoverableError);
    expect(error.message).toBe('SMTP delivery failed (EENVELOPE, 550)');
    expect(error.stack).not.toContain('persona@ejemplo.cl');
    expect(error.cause).toBeUndefined();
  });

  it('ignores an error code that could carry data', async () => {
    const { process } = setup(
      Object.assign(new Error('x'), { code: 'persona@ejemplo.cl' }),
    );

    const error = await failureOf(process(job));

    expect(error.message).toBe('SMTP delivery failed (unknown)');
  });
});

describe('recipients the api accepts', () => {
  it.each(['ñandu@example.cl', 'x@ñandú.cl', 'a!b@example.com'])(
    'sends to %s',
    async (to) => {
      const sent: string[] = [];
      const process = processorOf({
        send: async (message) => {
          sent.push(message.to);
        },
      });

      await process({
        id: 'email-password_reset-1',
        name: 'password-reset',
        data: {
          to,
          name: 'Persona',
          link: 'https://example.cl/recuperar#token=x',
          expiresAt: '2026-12-01T10:00:00.000Z',
        },
      });

      expect(sent).toEqual([to]);
    },
  );
});
