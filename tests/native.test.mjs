import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { capturePrints, wait } from './helpers.mjs';

// Compila src/ como lo haría Metro (*.native.ts) con un react-native de mentira.
async function loadNative() {
  const result = await build({
    entryPoints: [path.resolve(import.meta.dirname, '../src/index.ts')],
    bundle: true, write: false, format: 'esm', platform: 'neutral',
    resolveExtensions: ['.native.ts', '.ts'],
    plugins: [{
      name: 'react-native',
      setup(setup) {
        setup.onResolve({ filter: /^react-native$/ }, () => ({ path: 'react-native', namespace: 'fake' }));
        setup.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: 'export const { AppState, Platform } = globalThis.fakeNative;' }));
      },
    }],
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputFiles[0].text).toString('base64')}`);
}

test('React Native: segundo plano y errores no controlados', async () => {
  let changeState;
  let globalHandler;
  let rejections;
  const previous = [];
  globalThis.__DEV__ = true;
  globalThis.fakeNative = {
    Platform: { OS: 'ios' },
    AppState: { addEventListener: (_, listener) => { changeState = listener; return { remove() { changeState = undefined; } }; } },
  };
  globalThis.ErrorUtils = {
    getGlobalHandler: () => (error, fatal) => { previous.push([error.message, fatal]); console.error(error); },
    setGlobalHandler: handler => { globalHandler = handler; },
  };
  globalThis.HermesInternal = { enablePromiseRejectionTracker: options => { rejections = options; } };

  const { batch, createLogger } = await loadNative();
  const sent = [];
  const prints = await capturePrints(async () => {
    const L = createLogger({ captureErrors: true, captureConsole: true, send: batch(logs => { sent.push(...logs); }, { every: 60_000 }) });
    L.log('espera');
    await wait(5);
    assert.equal(sent.length, 0);
    changeState('background');
    await wait(5);
    assert.deepEqual(sent.map(log => [log.args[0], log.platform]), [['espera', 'ios']], 'al salir de la app se envía');

    globalHandler(new Error('fatal'), true);
    await wait(5);
    rejections.onUnhandled(1, new Error('promesa'));
    await wait(5);
    assert.deepEqual(sent.slice(1).map(log => [log.args[0].message, log.extra]), [
      ['fatal', { uncaught: true, fatal: true }],
      ['promesa', { uncaught: true, fatal: false }],
    ], 'una sola vez cada uno');
    assert.deepEqual(previous, [['fatal', true]], 'React Native sigue recibiendo el error');

    L.stop();
    assert.equal(changeState, undefined);
    globalHandler(new Error('después'), true);
    await wait(5);
    assert.equal(sent.length, 3);
  });
  assert.ok(prints.some(item => String(item[1]).startsWith('Uncaught (in promise')));
});
