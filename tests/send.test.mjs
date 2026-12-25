import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePrints, createServer, library, wait } from './helpers.mjs';

const { batch, createLogger } = library;
const post = url => logs => fetch(url, { method: 'POST', body: JSON.stringify({ logs }) });

test('batch propio con fetch: un 500 se reintenta y un 401 se descarta', async () => {
  const server = await createServer([500, 200, 401]);
  const failures = [];
  const L = createLogger({
    console: false,
    send: batch(post(server.url), { every: 1, retry: { times: 2, delay: 5 }, onError: (error, logs, dropped) => failures.push([error.status, dropped]) }),
  });
  try {
    L.info('uno');
    await L.flush();
    assert.deepEqual(server.requests.map(item => item.status), [500, 200]);
    assert.deepEqual(server.received(), ['uno']);
    await capturePrints(async () => {
      L.info('dos');
      await L.flush();
    });
    assert.equal(server.requests.length, 3);
    assert.deepEqual(failures, [[401, true]]);
  } finally {
    L.stop();
    await server.close();
  }
});

test('función propia: avisa si el servidor contesta mal, y { ok: false } propio no molesta', async () => {
  const server = await createServer([500]);
  try {
    const prints = await capturePrints(async () => {
      const L = createLogger({ console: false, send: [log => post(server.url)([log]), () => ({ ok: false }), () => null] });
      L.info('uno');
      await wait(100);
    });
    assert.equal(prints.length, 1);
    assert.match(String(prints[0].at(-1)), /answered 500/);
  } finally {
    await server.close();
  }
});

test('objeto propio con filtros, y un send equivocado avisa al crear', () => {
  const sent = [];
  const L = createLogger({ console: false, send: { level: 'error', send: log => sent.push(log.message) } });
  L.info('no');
  L.error('sí');
  assert.deepEqual(sent, ['sí']);
  for (const send of ['https://mi-api.com', {}, [undefined]]) assert.throws(() => createLogger({ send }), /Each send must be/);
});
