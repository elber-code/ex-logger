import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const cli = path.resolve(import.meta.dirname, '../lib/cli.cjs');

test('crea logger.ts donde toca y nunca reemplaza', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ex-logger-'));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
  try {
    assert.match(run().stderr, /there is no package\.json/);
    fs.writeFileSync(path.join(root, 'package.json'), '{}');
    assert.match(run().stdout, /Created logger\.js/);
    fs.writeFileSync(path.join(root, 'tsconfig.json'), '{}');
    fs.mkdirSync(path.join(root, 'src'));
    assert.match(run().stdout, /npm install @elberpg\/ex-logger/);
    const file = path.join(root, 'src/logger.ts');
    assert.match(fs.readFileSync(file, 'utf8'), /export const L = createLogger/);
    fs.writeFileSync(file, 'mío');
    assert.equal(run().status, 1);
    assert.equal(fs.readFileSync(file, 'utf8'), 'mío');
    assert.equal(run('utils/log.ts').status, 0);
    assert.ok(fs.existsSync(path.join(root, 'utils/log.ts')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
