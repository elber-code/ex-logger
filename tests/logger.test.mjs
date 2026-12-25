import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePrints, library, wait } from './helpers.mjs';

const { createLogger } = library;
const collect = (options = {}) => {
  const logs = [];
  return { logs, L: createLogger({ console: false, send: log => { logs.push(log); }, ...options }) };
};

test('separa texto, datos y error, y pone lo demás', () => {
  const { logs, L } = collect();
  L.info('Total', 5, true, { id: 1 });
  L.error('Falló', Object.assign(new TypeError('sin red'), { code: 'E1' }));
  L.log({ a: 1 }, [2]);
  L.error(new Error('solo error'));
  assert.equal(logs[0].message, 'Total 5 true');
  assert.deepEqual(logs[0].data, { id: 1 });
  assert.equal(logs[0].platform, 'node');
  assert.ok(!Number.isNaN(Date.parse(logs[0].time)));
  assert.equal(logs[1].message, 'Falló');
  assert.equal(logs[1].error.name, 'TypeError');
  assert.equal(logs[1].error.code, 'E1');
  assert.match(logs[1].error.stack, /sin red/);
  assert.deepEqual(logs[2].data, [{ a: 1 }, [2]]);
  assert.equal(logs[3].message, 'solo error');
  assert.equal(new Set(logs.map(log => log.id)).size, 4);
  assert.equal(new Set(logs.map(log => log.session)).size, 1);
});

test('tipos propios: nivel, icono y consola', async () => {
  const prints = await capturePrints(() => {
    const { logs, L } = collect({ console: true, types: { payment: { icon: '💳' }, myError: { level: 'error' }, warn: { icon: '⚠️' } } });
    L.payment('Pago', { id: 25 });
    L.myError('Mal');
    L.warn('Ojo');
    L.info('Igual', 1);
    assert.deepEqual(logs.map(log => [log.type, log.level]), [['payment', 'info'], ['myError', 'error'], ['warn', 'warn'], ['info', 'info']]);
  });
  assert.deepEqual(prints, [
    ['log', '💳 [payment]', 'Pago', { id: 25 }],
    ['error', '[myError]', 'Mal'],
    ['warn', '⚠️', 'Ojo'],
    ['info', 'Igual', 1],
  ]);
});

test('configuración equivocada avisa con claridad', () => {
  assert.throws(() => createLogger({ types: { flush: {} } }), /"flush" is already used/);
  assert.throws(() => createLogger({ types: { a: { level: 'grave' } } }), /Unknown level "grave" in types\.a/);
  assert.throws(() => createLogger({ send: { send() {}, only: ['pago'] } }), /Unknown type "pago" in only/);
});

test('niveles y filtros por destino', async () => {
  const errors = [];
  const some = [];
  const prints = await capturePrints(() => {
    const L = createLogger({
      level: 'info',
      console: 'warn',
      types: { payment: {} },
      send: [{ level: 'error', send: log => errors.push(log.message) }, { only: ['payment'], send: log => some.push(log.message) }],
    });
    L.debug('a'); L.info('b'); L.warn('c'); L.error('d'); L.payment('e');
  });
  assert.deepEqual([errors, some], [['d'], ['e']]);
  assert.deepEqual(prints.map(item => item[0]), ['warn', 'error']);
});

test('interceptores: mirar, cambiar y descartar, en orden', () => {
  const seen = [];
  const { logs, L } = collect({
    intercept: [
      log => { seen.push(log.message); },
      log => (log.message === 'no' ? false : { ...log, message: log.message.toUpperCase() }),
    ],
  });
  L.log('si'); L.log('no');
  assert.deepEqual(seen, ['si', 'no']);
  assert.deepEqual(logs.map(log => log.message), ['SI']);
});

test('contexto: fijo, por función, setContext y with', () => {
  let screen = 'Inicio';
  const { logs, L } = collect({ context: () => ({ screen }) });
  L.log('1');
  screen = 'Pago';
  L.setContext({ userId: 7, token: 'abc' });
  L.with({ step: 2 }).with({ part: 'b' }).log('2');
  L.setContext({ userId: undefined });
  L.log('3');
  assert.deepEqual(logs.map(log => log.context), [
    { screen: 'Inicio' },
    { screen: 'Pago', userId: 7, token: '[hidden]', step: 2, part: 'b' },
    { screen: 'Pago', token: '[hidden]' },
  ]);
});

test('oculta datos privados en lo que envía, no en la consola', async () => {
  const data = { password: 'x', accessToken: 'y', 'api-key': 'z', user: { Card_Number: 1, name: 'Ana', curp: 'C' } };
  const { logs, L } = collect({ console: true, redact: ['curp'] });
  const prints = await capturePrints(() => L.log(data));
  assert.equal(prints[0][1], data);
  assert.deepEqual(logs[0].data, {
    password: '[hidden]', accessToken: '[hidden]', 'api-key': '[hidden]',
    user: { Card_Number: '[hidden]', name: 'Ana', curp: '[hidden]' },
  });
  const open = collect({ redact: false });
  open.L.log({ password: 'x' });
  assert.deepEqual(open.logs[0].data, { password: 'x' });
});

test('acepta cualquier cosa y guarda una copia', () => {
  const { logs, L } = collect();
  const loop = { name: 'a' };
  loop.self = loop;
  const deep = JSON.parse('{"a":'.repeat(30) + '1' + '}'.repeat(30));
  L.log(loop, deep, new Map([['k', 1n]]), new Set([1]), () => {}, new Date(0), new Date(NaN), { get bad() { throw new Error('no'); } }, Symbol('s'), NaN, undefined, null);
  L.log(Array.from({ length: 500 }, (_, index) => index));
  L.log('x'.repeat(50_000));
  L.log(new Error('uno', { cause: new Error('dos') }));
  const live = { count: 1 };
  L.log(live);
  live.count = 2;
  assert.doesNotThrow(() => JSON.stringify(logs));
  assert.equal(logs[0].data[0].self, '[circular]');
  assert.deepEqual(logs[0].data[2], { k: '1' });
  assert.equal(logs[0].data[5], '1970-01-01T00:00:00.000Z');
  assert.equal(logs[1].data.length, 101);
  assert.equal(logs[2].message.length, 10_001);
  assert.equal(logs[3].error.cause.message, 'dos');
  assert.deepEqual(logs[4].data, { count: 1 });
});

test('nada de lo que falle adentro llega a la app', async () => {
  await capturePrints(async () => {
    const good = [];
    const L = createLogger({
      send: [() => { throw new Error('a'); }, async () => { throw new Error('b'); }, log => { good.push(log); }],
    });
    assert.doesNotThrow(() => L.log('sigue'));
    await wait(5);
    assert.equal(good.length, 1);
    const broken = createLogger({ send: () => {}, intercept: () => { throw new Error('c'); }, context: () => { throw new Error('d'); } });
    assert.doesNotThrow(() => broken.log('sigue'));
  });
});

test('captureConsole envía sin repetir, sin ciclos y se puede quitar', async () => {
  const prints = await capturePrints(async () => {
    const before = console.log;
    const { logs, L } = collect({ console: true, captureConsole: true, send: log => { logs2.push(log.message); console.log('desde el destino'); } });
    const logs2 = [];
    console.log('hola', { a: 1 });
    L.info('directo');
    assert.deepEqual(logs2, ['hola', 'directo', 'desde el destino']);
    // Volver a ejecutar logger.ts en desarrollo no envuelve la consola dos veces.
    const again = [];
    const second = createLogger({ captureConsole: true, send: log => { again.push(log.message); } });
    console.warn('una vez');
    assert.deepEqual(again, ['una vez']);
    assert.equal(logs2.includes('una vez'), false);
    second.stop();
    assert.equal(console.log, before);
    void logs; void L;
  });
  assert.equal(prints.filter(item => item[1] === 'hola').length, 1);
  assert.equal(prints.filter(item => item[1] === 'una vez').length, 1);
});
