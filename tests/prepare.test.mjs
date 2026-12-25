import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePrints, createServer, createStorage, library } from './helpers.mjs';

const { createLogger, http } = library;
class ApiError extends Error {}

const collect = options => {
  const logs = [];
  return { logs, L: createLogger({ console: false, send: log => { logs.push(log); }, ...options }) };
};

test('agrega campos a lo que se envía y la consola no cambia', async () => {
  const error = new ApiError('sin red');
  const { logs, L } = collect({
    console: true,
    prepare: (log, args) => ({ name: 'tienda', kind: args.some(arg => arg instanceof ApiError) ? 'api' : undefined, first: `${log.type}:${log.args[0]}` }),
  });
  const prints = await capturePrints(() => { L.info('Hola', { id: 1 }); L.error('Falló', error); });
  assert.deepEqual(prints, [['info', 'Hola', { id: 1 }], ['error', 'Falló', error]]);
  assert.equal(logs[0].name, 'tienda');
  assert.equal(logs[0].first, 'info:Hola');
  assert.deepEqual(logs[0].args, ['Hola', { id: 1 }]);
  assert.ok(!('kind' in logs[0]));
  assert.equal(logs[1].kind, 'api');
  assert.equal(logs[1].args[1].message, 'sin red');
});

test('reemplaza un campo, oculta lo privado y va antes de los interceptores', () => {
  const seen = [];
  const { logs, L } = collect({
    prepare: log => ({ args: [`[x] ${log.args[0]}`], token: 'abc', user: { password: 'abc', id: 1 } }),
    intercept: log => { seen.push(log.args[0]); return log.args[0].includes('no') ? false : undefined; },
  });
  L.info('sí');
  L.info('no');
  assert.deepEqual(seen, ['[x] sí', '[x] no']);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].token, '[hidden]');
  assert.deepEqual(logs[0].user, { password: '[hidden]', id: 1 });
});

test('recibe args y extra tal como se pasaron', async () => {
  const calls = [];
  const user = new (class User { id = 7; })();
  const { logs, L } = collect({ extra: { app: 'x' }, prepare: (log, args, extra) => { calls.push([args, extra]); return { name: extra.name ?? 'tienda' }; } });
  const args = [{ a: 1 }, null, [1], 5];
  L.with({ user }).with({ name: 'pagos' }).log(...args);
  L.log();
  assert.deepEqual(calls[0][0], args);
  assert.equal(calls[0][0][0], args[0]);
  assert.equal(calls[0][1].user, user);
  assert.deepEqual(logs.map(log => log.name), ['pagos', 'tienda']);
  assert.deepEqual(logs[0].extra, { app: 'x', user: { id: 7 }, name: 'pagos' });
  assert.deepEqual(calls[1], [[], { app: 'x' }]);
});

test('si falla o no devuelve nada, el log llega igual', async () => {
  const broken = collect({ prepare: () => { throw new Error('ups'); } });
  const prints = await capturePrints(() => { broken.L.info('a'); broken.L.info('b'); });
  assert.deepEqual(broken.logs.map(log => log.args[0]), ['a', 'b']);
  assert.deepEqual(prints, [['warn', '[ex-logger] prepare failed: ups']]);
  const empty = collect({ prepare: () => {} });
  empty.L.info('c');
  assert.equal(empty.logs[0].args[0], 'c');
});

test('se ejecuta una vez aunque se reintente, y queda en lo guardado', async () => {
  const server = await createServer([500, 500]);
  const storage = createStorage();
  let runs = 0;
  let saved = '';
  const L = createLogger({
    console: false,
    prepare: () => ({ run: ++runs }),
    send: http({ url: server.url, retry: { times: 3, delay: 5 }, storage: { ...storage, setItem: (key, value) => { saved ||= value; return storage.setItem(key, value); } } }),
  });
  L.error('uno');
  await L.flush();
  L.stop();
  assert.equal(server.requests.length, 3);
  assert.deepEqual(server.requests.map(item => JSON.parse(item.text).logs[0].run), [1, 1, 1]);
  assert.equal(JSON.parse(saved)[0].run, 1);
  await server.close();
});
