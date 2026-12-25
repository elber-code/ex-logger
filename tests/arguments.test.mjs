import assert from 'node:assert/strict';
import { test } from 'node:test';
import { capturePrints, library } from './helpers.mjs';

const { createLogger } = library;
const logs = [];
const L = createLogger({ console: false, send: log => { logs.push(log); } });
const sent = (...args) => { L.info(...args); return logs.at(-1); };
const dataOf = value => sent(value).args[0];

test('valores sencillos llegan igual, y lo que JSON no tiene, como texto', () => {
  assert.deepEqual(sent('Total', 5, false, null).args, ['Total', 5, false, null]);
  assert.deepEqual(sent(undefined, 10n, Symbol('s'), NaN).args, [null, '10', 'Symbol(s)', 'NaN']);
  assert.deepEqual(sent().args, []);
});

test('cualquier otra cosa llega como JSON', () => {
  class User { id = 1; }
  assert.deepEqual(dataOf({ a: 1 }), { a: 1 });
  assert.deepEqual(dataOf([1, 'b', { c: 2 }]), [1, 'b', { c: 2 }]);
  assert.deepEqual(dataOf([]), []);
  assert.deepEqual(dataOf({}), {});
  assert.deepEqual(dataOf(new User()), { id: 1 });
  assert.deepEqual(dataOf(new Map([['a', 1]])), { a: 1 });
  assert.deepEqual(dataOf(new Set([1, 2])), [1, 2]);
  assert.equal(dataOf(function save() {}), '[function save]');
  assert.equal(dataOf(new Date(0)), '1970-01-01T00:00:00.000Z');
  assert.equal(dataOf(/a/g), '/a/g');
  assert.equal(dataOf(Promise.resolve()), '[Promise]');
  assert.equal(dataOf(new Uint8Array(8)), '[Uint8Array 8 bytes]');
  assert.equal(dataOf(new Blob(['a'])), '[Blob]');
  const button = { nodeType: 1, nodeName: 'BUTTON', id: 'pay', __reactFiber$x: { return: {} } };
  assert.deepEqual(dataOf({ target: button, other: { ...button, id: '' } }), { target: '[button#pay]', other: '[button]' });
});

test('objetos de fetch y formularios, con lo privado oculto', () => {
  const form = new FormData();
  form.append('name', 'Ana');
  form.append('password', 'x');
  assert.deepEqual(dataOf(form), { name: 'Ana', password: '[hidden]' });
  assert.deepEqual(dataOf(new Headers({ Authorization: 'x', Accept: 'y' })), { accept: 'y', authorization: '[hidden]' });
  assert.deepEqual(dataOf(new URLSearchParams('page=1&token=x')), { page: '1', token: '[hidden]' });
  assert.deepEqual(dataOf(new Response('', { status: 404, statusText: 'Not Found' })), { status: 404, statusText: 'Not Found', url: '' });
});

test('en React Native, FormData guarda sus campos en _parts y lo privado también se oculta', () => {
  const original = globalThis.FormData;
  globalThis.FormData = class { _parts = []; append(key, item) { this._parts.push([key, item]); } };
  try {
    const form = new FormData();
    form.append('email', 'a@b.c');
    form.append('password', 'x');
    form.append('photo', { uri: 'file:///1.jpg' });
    form.append('photo', { uri: 'file:///2.jpg' });
    assert.deepEqual(dataOf(form), { email: 'a@b.c', password: '[hidden]', photo: [{ uri: 'file:///1.jpg' }, { uri: 'file:///2.jpg' }] });
  } finally {
    globalThis.FormData = original;
  }
});

test('mezclas en cualquier orden, también con with y tipos propios', async () => {
  const first = new Error('uno');
  const log = sent({ a: 1 }, 'hola', first, [2], 3, new Error('dos'));
  assert.deepEqual([log.args[0], log.args[1], log.args[3], log.args[4]], [{ a: 1 }, 'hola', [2], 3]);
  assert.deepEqual([log.args[2].message, log.args[5].message], ['uno', 'dos']);

  const own = createLogger({ types: { payment: {} }, send: item => { logs.push(item); } });
  const args = [{ id: 25 }, [1], null, 7];
  const prints = await capturePrints(() => {
    own.with({ screen: 'Pago' }).log(...args);
    own.with({ screen: 'Pago' }).payment(...args);
  });
  assert.deepEqual(prints, [['log', ...args], ['log', '[payment]', ...args]]);
  for (const item of logs.slice(-2)) {
    assert.deepEqual([item.args, item.extra], [args, { screen: 'Pago' }]);
  }
});

test('algo enorme o muy enlazado no congela la app', () => {
  const nodes = Array.from({ length: 300 }, (_, id) => ({ id }));
  nodes.forEach((node, id) => { for (let link = 1; link <= 20; link++) node[`link${link}`] = nodes[(id * 7 + link * 13) % 300]; });
  const start = performance.now();
  const event = dataOf({ first: nodes[0], type: 'press', last: { ok: true } });
  dataOf(new Uint8Array(5_000_000));
  dataOf(Array.from({ length: 1_000_000 }, (_, id) => id));
  dataOf(Object.fromEntries(Array.from({ length: 100_000 }, (_, id) => [`k${id}`, id])));
  assert.ok(performance.now() - start < 1000);
  // Lo de arriba siempre llega, aunque lo de adentro se resuma.
  assert.equal(event.type, 'press');
  assert.deepEqual(event.last, { ok: true });
  assert.equal(event.first.id, 0);
  assert.ok(JSON.stringify(event).length < 200_000);
});
