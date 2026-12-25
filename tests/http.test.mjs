import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { capturePrints, createServer, createStorage, library, wait } from './helpers.mjs';

const { batch, createLogger, http } = library;
const servers = [];
const start = async (...args) => {
  const server = await createServer(...args);
  servers.push(server);
  return server;
};
const loggerTo = (url, options = {}) => createLogger({ console: false, send: http({ url, ...options }) });
const FAST = { delay: 10, maxDelay: 40 };
after(() => Promise.all(servers.map(server => server.close())));

describe('envío', { concurrency: 1 }, () => {
  test('manda URL, headers y formato por defecto', async () => {
    const server = await start();
    const L = loggerTo(server.url, { headers: { Authorization: 'Bearer abc', 'X-App': 'demo' } });
    L.info('uno', { a: 1 });
    L.info('dos');
    await L.flush();
    assert.equal(server.requests.length, 1);
    const [request] = server.requests;
    assert.equal(request.method, 'POST');
    assert.equal(request.headers['content-type'], 'application/json');
    assert.equal(request.headers.authorization, 'Bearer abc');
    assert.equal(request.headers['x-app'], 'demo');
    assert.deepEqual(JSON.parse(request.text).logs.map(log => [log.args[0], log.args[1]]), [['uno', { a: 1 }], ['dos', undefined]]);
  });

  test('headers que cambian, método y formato propio', async () => {
    const server = await start();
    let turn = 0;
    const L = loggerTo(server.url, {
      method: 'PUT',
      headers: async () => ({ Authorization: `Bearer ${++turn}`, 'Content-Type': 'text/plain' }),
      body: logs => logs.map(log => log.args[0]).join('\n'),
    });
    L.log('a'); L.log('b'); await L.flush();
    L.log('c'); await L.flush();
    assert.deepEqual(server.requests.map(item => [item.method, item.headers.authorization, item.headers['content-type'], item.text]),
      [['PUT', 'Bearer 1', 'text/plain', 'a\nb'], ['PUT', 'Bearer 2', 'text/plain', 'c']]);
  });

  test('junta por cantidad y por tiempo, y un error no espera', async () => {
    const server = await start();
    const L = loggerTo(server.url, { size: 3, every: 400 });
    const arrives = async (text, limit) => {
      const end = performance.now() + limit;
      while (!server.received().includes(text) && performance.now() < end) await wait(5);
      return server.received().includes(text);
    };
    L.log('1'); L.log('2'); L.log('3'); L.log('4');
    assert.ok(await arrives('4', 300));
    assert.deepEqual(server.received(), ['1', '2', '3', '4']);
    assert.equal(server.requests.length, 2);
    L.log('5');
    assert.equal(await arrives('5', 100), false);
    assert.ok(await arrives('5', 2000));
    L.error('6');
    assert.ok(await arrives('6', 300), 'no espera los 400 ms');
  });

  test('reintenta las veces pedidas, esperando cada vez más, sin repetir ni desordenar', async () => {
    const server = await start([500, 503, 429]);
    const L = loggerTo(server.url, { retry: { times: 3, delay: 30, maxDelay: 1000 } });
    L.log('a'); L.log('b');
    await L.flush();
    assert.deepEqual(server.requests.map(item => item.status), [500, 503, 429, 200]);
    assert.deepEqual(server.received(), ['a', 'b']);
    const gaps = server.requests.slice(1).map((item, index) => item.at - server.requests[index].at);
    assert.ok(gaps[0] >= 25 && gaps[1] >= 55 && gaps[2] >= 115, gaps.join());
  });

  test('si se acaban los reintentos o el servidor lo rechaza, avisa y sigue con lo demás', async () => {
    await capturePrints(async () => {
      const failures = [];
      const onError = (error, logs, dropped) => failures.push([error.status, logs.map(log => log.args[0]), dropped]);
      const tired = await start([500, 500]);
      const L = loggerTo(tired.url, { size: 1, retry: { times: 1, ...FAST }, onError });
      L.log('perdido'); L.log('bien');
      await L.flush();
      assert.deepEqual(failures, [[500, ['perdido'], true]]);
      assert.deepEqual(tired.received(), ['bien']);

      const strict = await start([401]);
      const M = loggerTo(strict.url, { retry: { times: 5, ...FAST }, onError });
      M.log('sin permiso');
      await M.flush();
      assert.equal(strict.requests.length, 1, 'un 401 no se reintenta');
      const none = await start([500]);
      const N = loggerTo(none.url, { retry: 0, onError });
      N.log('x');
      await N.flush();
      assert.equal(none.requests.length, 1);
    });
  });

  test('respeta Retry-After hasta el máximo', async () => {
    const server = await start([429], { 'Retry-After': '1' });
    const L = loggerTo(server.url, { retry: { times: 1, delay: 1, maxDelay: 80 } });
    L.log('a');
    await L.flush();
    const gap = server.requests[1].at - server.requests[0].at;
    assert.ok(gap >= 75 && gap < 500, String(gap));
  });

  test('sin conexión guarda los logs y los manda cuando vuelve', async () => {
    await capturePrints(async () => {
      const server = await start();
      let online = false;
      const drops = [];
      const L = createLogger({
        console: false,
        send: batch(async logs => {
          if (!online) throw new TypeError('Network request failed');
          await fetch(server.url, { method: 'POST', body: JSON.stringify({ logs }) });
        }, { retry: { times: 1, ...FAST }, maxQueue: 3, onError: (error, logs, dropped) => drops.push(dropped) }),
      });
      for (const text of ['1', '2', '3', '4', '5']) L.log(text);
      await L.flush();
      assert.deepEqual(server.received(), []);
      assert.deepEqual(drops, [false]);
      online = true;
      await wait(90); // vuelve a intentar solo
      assert.deepEqual(server.received(), ['3', '4', '5'], 'conserva los más nuevos');
    });
  });

  test('un servidor que no contesta no detiene nada', async () => {
    await capturePrints(async () => {
      const server = await start([0]);
      const L = loggerTo(server.url, { timeout: 40, retry: { times: 1, ...FAST } });
      L.log('a');
      await L.flush();
      assert.deepEqual(server.received(), ['a']);
    });
  });

  test('con storage los pendientes sobreviven al cierre de la app', async () => {
    await capturePrints(async () => {
      const server = await start();
      const storage = createStorage();
      const key = 'cola';
      const offline = createLogger({
        console: false,
        send: batch(() => { throw new Error('sin red'); }, { storage, storageKey: key, retry: 0 }),
      });
      offline.log('antes de cerrar');
      await offline.flush();
      await wait(10);
      offline.stop();
      assert.equal(JSON.parse(storage.data[key]).length, 1);

      const L = loggerTo(server.url, { storage, storageKey: key });
      L.log('al abrir');
      await wait(60);
      assert.deepEqual(server.received(), ['antes de cerrar', 'al abrir']);
      await wait(10);
      assert.equal(storage.data[key], '[]');

      const damaged = loggerTo(server.url, { storage: createStorage({ cola: '{mal' }), storageKey: key });
      damaged.log('con archivo dañado');
      await wait(10);
      await damaged.flush();
      assert.ok(server.received().includes('con archivo dañado'));
    });
  });

  test('sin URL no envía nada y la app sigue', async () => {
    const prints = await capturePrints(async () => {
      const L = createLogger({ console: false, send: http({ url: undefined }) });
      L.log('a');
      await L.flush();
    });
    assert.match(prints.flat().join(' '), /http has no url/);
  });

  test('mil logs seguidos llegan completos y en orden', async () => {
    const server = await start([500]);
    const L = loggerTo(server.url, { size: 100, maxQueue: 2000, retry: FAST });
    const begin = performance.now();
    for (let index = 0; index < 1000; index++) L.log(String(index), { index, user: { name: 'Ana', tags: ['a', 'b'] } });
    const spent = performance.now() - begin;
    await L.flush();
    assert.deepEqual(server.received(), Array.from({ length: 1000 }, (_, index) => String(index)));
    assert.ok(spent < 200, `${spent} ms`);
    console.log(`# 1000 logs: ${spent.toFixed(1)} ms`);
  });
});
