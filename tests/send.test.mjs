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
  const L = createLogger({ console: false, send: { level: 'error', send: log => sent.push(log.args[0]) } });
  L.info('no');
  L.error('sí');
  assert.deepEqual(sent, ['sí']);
  for (const send of ['https://mi-api.com', {}, [5]]) assert.throws(() => createLogger({ send }), /Each send must be/);
});

test('mi propio send recibe tipo, args, extra y lo de prepare, listo para JSON', () => {
  const calls = [];
  const L = createLogger({
    console: false,
    extra: { app: 'tienda' },
    prepare: (log, args, extra) => ({ name: extra.name ?? 'general' }),
    send: ({ type, name, args, extra, level }) => calls.push({ type, name, args, extra, level }),
  });
  L.error(1, 2);
  L.with({ name: 'pagos' }).with({ token: 'abc' }).error('texto', new TypeError('falló'), { password: 'x' });
  assert.deepEqual(calls[0], { type: 'error', name: 'general', args: [1, 2], extra: { app: 'tienda' }, level: 'error' });
  const [text, error, data] = JSON.parse(JSON.stringify(calls[1].args));
  assert.deepEqual([text, error.name, error.message, data], ['texto', 'TypeError', 'falló', { password: '[hidden]' }]);
  assert.deepEqual([calls[1].name, calls[1].extra], ['pagos', { app: 'tienda', name: 'pagos', token: '[hidden]' }]);
});
