/* eslint-disable @typescript-eslint/no-require-imports, no-console -- run with
   `node -e` inside a container: CommonJS, and the console is its interface. */
// Run by smoke.sh inside the web container: it must reach the api (the positive
// control) and must not open a connection to any of the targets in BLOCKED
// ("host:port" separated by spaces: names and addresses of the data services).
'use strict';

const net = require('node:net');

const TIMEOUT_MS = 3000;

function opens(target) {
  const at = target.lastIndexOf(':');
  return new Promise((resolve) => {
    const socket = net.connect({
      host: target.slice(0, at),
      port: Number(target.slice(at + 1)),
    });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(TIMEOUT_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function main() {
  const blocked = (process.env.BLOCKED || '').split(' ').filter(Boolean);
  if (blocked.length === 0) throw new Error('no targets to check');
  if (!(await opens('api:3000'))) {
    throw new Error('the positive control (api:3000) did not connect');
  }
  const results = await Promise.all(blocked.map(opens));
  const reached = blocked.filter((_target, index) => results[index]);
  if (reached.length > 0) throw new Error(`it reached ${reached.join(', ')}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
