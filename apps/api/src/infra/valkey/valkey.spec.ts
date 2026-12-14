import { describe, expect, it, mock } from 'bun:test';
import { closeValkeyClient, type ValkeyClient } from './valkey';

function fakeClient(status: string, quit: () => Promise<string>) {
  const client = { status, quit: mock(quit), disconnect: mock() };
  return { client, asClient: client as unknown as ValkeyClient };
}

const hangs = () => new Promise<string>(() => undefined);

describe('closeValkeyClient', () => {
  it('quits a ready connection', async () => {
    const { client, asClient } = fakeClient('ready', async () => 'OK');
    await closeValkeyClient(asClient, 100);

    expect(client.quit).toHaveBeenCalled();
    expect(client.disconnect).not.toHaveBeenCalled();
  });

  it.each(['wait', 'connecting', 'connect', 'reconnecting', 'close', 'end'])(
    'disconnects without QUIT when the client is %s',
    async (status) => {
      const { client, asClient } = fakeClient(status, hangs);
      await closeValkeyClient(asClient, 100);

      expect(client.quit).not.toHaveBeenCalled();
      expect(client.disconnect).toHaveBeenCalled();
    },
  );

  it('does not wait forever for a frozen server', async () => {
    const { client, asClient } = fakeClient('ready', hangs);

    await expect(closeValkeyClient(asClient, 50)).rejects.toThrow(
      'Valkey QUIT took more than 50 ms',
    );
    expect(client.disconnect).toHaveBeenCalled();
  });
});
