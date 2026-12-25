import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePrints, library, wait } from './helpers.mjs';

const { createLogger } = library;
const collect = (options = {}) => {
  const logs = [];
  return { logs, L: createLogger({ console: false, send: log => { logs.push(log); }, ...options }) };
};

test('envía el tipo, los args en orden y lo demás', () => {
  const { logs, L } = collect();
  L.info('Total', 5, true, { id: 1 });
  L.error('Falló', Object.assign(new TypeError('sin red'), { code: 'E1' }));
  L.error(1, 2);
  L.log();
  assert.deepEqual(logs[0].args, ['Total', 5, true, { id: 1 }]);
  assert.deepEqual(Object.keys(logs[0]).sort(), ['args', 'id', 'level', 'platform', 'session', 'time', 'type']);
  assert.equal(logs[0].platform, 'node');
  assert.ok(!Number.isNaN(Date.parse(logs[0].time)));
  const [text, error] = logs[1].args;
  assert.equal(text, 'Falló');
  assert.deepEqual([error.name, error.message, error.code], ['TypeError', 'sin red', 'E1']);
  assert.match(error.stack, /sin red/);
  assert.deepEqual([logs[2].type, logs[2].args], ['error', [1, 2]]);
  assert.deepEqual(logs[3].args, []);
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
      send: [{ level: 'error', send: log => errors.push(log.args[0]) }, { only: ['payment'], send: log => some.push(log.args[0]) }],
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
      log => { seen.push(log.args[0]); },
      log => (log.args[0] === 'no' ? false : { ...log, args: [log.args[0].toUpperCase()] }),
    ],
  });
  L.log('si'); L.log('no');
  assert.deepEqual(seen, ['si', 'no']);
  assert.deepEqual(logs.map(log => log.args[0]), ['SI']);
});

test('extra: fijo, por función, setExtra y with', () => {
  let screen = 'Inicio';
  const { logs, L } = collect({ extra: () => ({ screen }) });
  L.log('1');
  screen = 'Pago';
  L.setExtra({ userId: 7, token: 'abc' });
  L.with({ step: 2 }).with({ part: 'b' }).log('2');
  L.setExtra({ userId: undefined });
  L.log('3');
  assert.deepEqual(logs.map(log => log.extra), [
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
  assert.deepEqual(logs[0].args[0], {
    password: '[hidden]', accessToken: '[hidden]', 'api-key': '[hidden]',
    user: { Card_Number: '[hidden]', name: 'Ana', curp: '[hidden]' },
  });
  const open = collect({ redact: false });
  open.L.log({ password: 'x' });
  assert.deepEqual(open.logs[0].args[0], { password: 'x' });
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
  assert.equal(logs[0].args[0].self, '[circular]');
  assert.deepEqual(logs[0].args[2], { k: '1' });
  assert.equal(logs[0].args[5], '1970-01-01T00:00:00.000Z');
  assert.deepEqual(logs[0].args.slice(6), ['Invalid Date', { bad: '[unreadable]' }, 'Symbol(s)', 'NaN', null, null]);
  assert.equal(logs[1].args[0].length, 101);
  assert.equal(logs[2].args[0].length, 10_001);
  assert.equal(logs[3].args[0].cause.message, 'dos');
  assert.deepEqual(logs[4].args[0], { count: 1 });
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
    const broken = createLogger({ send: () => {}, intercept: () => { throw new Error('c'); }, extra: () => { throw new Error('d'); } });
    assert.doesNotThrow(() => broken.log('sigue'));
  });
});

test('captureConsole envía sin repetir, sin ciclos y se puede quitar', async () => {
  const prints = await capturePrints(async () => {
    const before = console.log;
    const { logs, L } = collect({ console: true, captureConsole: true, send: log => { logs2.push(log.args[0]); console.log('desde el destino'); } });
    const logs2 = [];
    console.log('hola', { a: 1 });
    L.info('directo');
    assert.deepEqual(logs2, ['hola', 'directo', 'desde el destino']);
    // Volver a ejecutar logger.ts en desarrollo no envuelve la consola dos veces.
    const again = [];
    const second = createLogger({ captureConsole: true, send: log => { again.push(log.args[0]); } });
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

test('console propia: imprime a tu manera, vacía no imprime, y se envía igual', async () => {
  const shown = [];
  const logs = [];
  const error = new Error('x');
  const send = log => { logs.push(log); };
  const prints = await capturePrints(() => {
    const L = createLogger({ send, extra: { app: 'a' }, console: (type, args, extra) => { shown.push([type, args, extra]); } });
    L.with({ screen: 'Pago' }).error(error, 1);
    createLogger({ send, console: () => {} }).log('callado');
    createLogger({ send, console: false }).log('callado');
    assert.doesNotThrow(() => createLogger({ send, console: () => { throw new Error('ups'); } }).log('sigue'));
    // Imprimir con console desde tu función no se envía dos veces.
    const captured = createLogger({ send, captureConsole: true, console: (type, args) => console.log(type, ...args) });
    captured.info('una vez');
    captured.stop();
  });
  assert.equal(shown[0][1][0], error);
  assert.deepEqual([shown[0][0], shown[0][2]], ['error', { app: 'a', screen: 'Pago' }]);
  assert.deepEqual(logs.map(log => log.args.at(-1)), [1, 'callado', 'callado', 'sigue', 'una vez']);
  assert.deepEqual(prints, [['warn', '[ex-logger] your console function failed: ups'], ['log', 'info', 'una vez']]);
});

test('send apagado según el ambiente', () => {
  const sent = [];
  for (const send of [false, null, undefined, [false, undefined]]) assert.doesNotThrow(() => createLogger({ console: false, send }).log('a'));
  createLogger({ console: false, send: [false, log => sent.push(log.type)] }).log('a');
  assert.deepEqual(sent, ['log']);
});

test('un logger guardado de with lleva siempre su extra y no afecta a los demás', () => {
  const { logs, L } = collect({ types: { payment: {} } });
  const card = L.with({ screen: 'Card' });
  const home = L.with({ screen: 'Home' });
  card.log('a');
  home.error('b');
  card.with({ id: 25 }).payment('c');
  L.setExtra({ userId: 7 });
  card.warn('d');
  L.log('e');
  assert.deepEqual(logs.map(log => log.extra), [
    { screen: 'Card' }, { screen: 'Home' }, { screen: 'Card', id: 25 }, { userId: 7, screen: 'Card' }, { userId: 7 },
  ]);
});
