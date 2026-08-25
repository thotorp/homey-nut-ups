'use strict';

const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { NutClient, NutError } = require('../lib/nut-client');

/** Minimal upsd-etterligning som svarer pa det klienten faktisk sender. */
function startServer(handler) {
  return new Promise((resolve) => {
    // Sokler ma spores og rives ned eksplisitt: server.close() slutter bare a
    // ta imot nye forbindelser og fullforer aldri sa lenge en klient henger
    // igjen - da blir testkjoringen staende for alltid.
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

test('leser variabler fra serveren', async () => {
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

test('en ERR laser ikke koen', async () => {
  // Dette er feilen i node-nut: busy-flagget nullstilles bare pa den
  // vellykkede veien, sa forste ERR gjor klienten ubrukelig til omstart.
  const server = await startServer(standard);
  const { port } = server.address();
  const c = new NutClient({ host: '127.0.0.1', port });
  await c.connect();

  await assert.rejects(() => c.send('TULL'), (e) => e instanceof NutError);
  // Ma fortsatt virke etterpa:
  assert.deepStrictEqual(await c.listUps(), ['ups']);

  await c.disconnect();
  await server.stopp();
});

test('tom innlogging avvises av serveren uten a henge klienten', async () => {
  const server = await startServer((line) => {
    // Slik oppforer Synology seg pa en tom verdi - og det var nettopp denne
    // svarveien som lot node-nut henge.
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

test('kommandoer serialiseres, ikke flettes', async () => {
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

test('tilkobling til dod vert feiler ryddig', async () => {
  const c = new NutClient({ host: '127.0.0.1', port: 1, timeout: 1500 });
  await assert.rejects(() => c.connect(), (e) => e instanceof NutError);
});
