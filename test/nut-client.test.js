'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { NutClient, NutError } = require('../lib/nut-client');

/** Minimal upsd imitation that replies to what the client actually sends. */
function startServer(handler) {
  return new Promise((resolve) => {
    // Sockets have to be tracked and torn down explicitly: server.close() only
    // stops accepting new connections and never completes as long as a client is
    // still attached, which leaves the test run hanging forever.
    const sockets = new Set();
    const server = net.createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
      socket.setEncoding('utf8');
      let buf = '';
      socket.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          const svar = handler(line);
          if (svar) socket.write(`${svar}\n`);
        }
      });
    });
    server.stopp = () => {
      for (const s of sockets) s.destroy();
      sockets.clear();
      return new Promise((res) => server.close(res));
    };
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

const standard = (line) => {
  if (line === 'LIST UPS') return 'BEGIN LIST UPS\nUPS ups "Eaton"\nEND LIST UPS';
  if (line === 'LIST VAR ups') return 'BEGIN LIST VAR ups\nVAR ups battery.charge "100"\nVAR ups ups.status "OL"\nEND LIST VAR ups';
  if (line.startsWith('USERNAME') || line.startsWith('PASSWORD') || line.startsWith('LOGIN')) return 'OK';
  if (line === 'LOGOUT') return 'OK Goodbye';
  return 'ERR UNKNOWN-COMMAND';
};

test('reads variables from the server', async () => {
  const server = await startServer(standard);
  const { port } = server.address();
  const c = new NutClient({ host: '127.0.0.1', port });
  await c.connect();
  assert.deepStrictEqual(await c.listUps(), ['ups']);
  const vars = await c.listVars('ups');
  assert.strictEqual(vars['battery.charge'], '100');
  await c.disconnect();
  await server.stopp();
});

test('an ERR does not lock the queue', async () => {
  // This is the bug in node-nut: the busy flag is only cleared on the
  // successful path, so the first ERR makes the client unusable until restart.
  const server = await startServer(standard);
  const { port } = server.address();
  const c = new NutClient({ host: '127.0.0.1', port });
  await c.connect();

  await assert.rejects(() => c.send('BOGUS'), (e) => e instanceof NutError);
  // Must still work afterwards:
  assert.deepStrictEqual(await c.listUps(), ['ups']);

  await c.disconnect();
  await server.stopp();
});

test('the server rejects an empty login without hanging the client', async () => {
  const server = await startServer((line) => {
    // This is how Synology behaves on an empty value, and it was exactly this
    // reply path that made node-nut hang.
    if (/^USERNAME\s*$/.test(line)) return 'ERR INVALID-ARGUMENT';
    return standard(line);
  });
  const { port } = server.address();
  const c = new NutClient({ host: '127.0.0.1', port, username: ' ' });
  await c.connect();
  await assert.rejects(() => c.login('ups'));
  assert.deepStrictEqual(await c.listUps(), ['ups']);
  await c.disconnect();
  await server.stopp();
});

test('commands are serialised, not interleaved', async () => {
  const server = await startServer(standard);
  const { port } = server.address();
  const c = new NutClient({ host: '127.0.0.1', port });
  await c.connect();
  const [a, b, d] = await Promise.all([c.listUps(), c.listVars('ups'), c.listUps()]);
  assert.deepStrictEqual(a, ['ups']);
  assert.strictEqual(b['ups.status'], 'OL');
  assert.deepStrictEqual(d, ['ups']);
  await c.disconnect();
  await server.stopp();
});

test('connecting to a dead host fails cleanly', async () => {
  const c = new NutClient({ host: '127.0.0.1', port: 1, timeout: 1500 });
  await assert.rejects(() => c.connect(), (e) => e instanceof NutError);
});
