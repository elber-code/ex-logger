import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from './helpers.mjs';

const library = path.resolve(import.meta.dirname, '../lib/index.cjs');

/** Corre un programa aparte, porque el error lo cierra. */
function run(url, code) {
  const program = `
    const { createLogger, http } = require(${JSON.stringify(library)});
    const create = () => createLogger({ console: false, captureErrors: true, send: http({ url: ${JSON.stringify(url)}, every: 60000, retry: { times: 5, delay: 5000 } }) });
    ${code}`;
  return new Promise(resolve => {
    const start = performance.now();
    const child = spawn(process.execPath, ['-e', program]);
    let stderr = '';
    child.stderr.on('data', part => { stderr += part; });
    child.on('close', status => resolve({ status, stderr, time: performance.now() - start }));
  });
}
const logsOf = server => server.requests.flatMap(item => JSON.parse(item.text).logs);

test('Node: un error sin atrapar se envía y el programa se cierra como siempre', { concurrency: true }, async t => {
  await Promise.all([
    t.test('error y lo que estaba esperando', async () => {
      const server = await createServer();
      const { status, stderr } = await run(server.url, "create().info('antes'); setTimeout(() => { throw new TypeError('sin atrapar'); }, 5);");
      assert.equal(status, 1);
      assert.match(stderr, /TypeError: sin atrapar/);
      const logs = logsOf(server);
      assert.deepEqual(logs.map(log => log.args[0].message ?? log.args[0]), ['antes', 'sin atrapar']);
      assert.deepEqual([logs[1].platform, logs[1].extra], ['node', { uncaught: true, fatal: true }]);
      await server.close();
    }),
    t.test('promesa sin catch, con dos loggers: una vez cada uno', async () => {
      const server = await createServer();
      const { status, stderr } = await run(server.url, "create(); create(); Promise.reject(new Error('promesa'));");
      assert.equal(status, 1);
      assert.match(stderr, /Error: promesa/);
      assert.equal(logsOf(server).length, 2);
      await server.close();
    }),
    t.test('sin servidor no se queda esperando', async () => {
      const { status, time } = await run('http://127.0.0.1:1/logs', "create(); setTimeout(() => { throw new Error('x'); }, 5);");
      assert.equal(status, 1);
      assert.ok(time < 4000, `${time} ms`);
    }),
    t.test('si la app ya maneja el error, no la cierra', async () => {
      const server = await createServer();
      const { status } = await run(server.url, "process.on('uncaughtException', () => setTimeout(() => process.exit(7), 200)); create(); setTimeout(() => { throw new Error('x'); }, 5);");
      assert.equal(status, 7);
      assert.equal(logsOf(server).length, 1);
      await server.close();
    }),
    t.test('stop deja a Node como estaba', async () => {
      const { status } = await run('http://127.0.0.1:1/logs', "const a = create(), b = create(); a.stop(); b.stop(); process.exit(process.listenerCount('uncaughtException'));");
      assert.equal(status, 0);
    }),
  ]);
});
