import { defineConfig } from 'tsup';

const outExtension = ({ format }: { format: string }) => ({ js: format === 'cjs' ? '.cjs' : '.mjs' });

export default defineConfig([
  { entry: ['src/index.ts'], format: ['cjs', 'esm'], dts: true, outDir: 'lib', outExtension },
  { entry: ['src/cli.ts'], format: ['cjs'], outDir: 'lib', outExtension, platform: 'node' },
]);
