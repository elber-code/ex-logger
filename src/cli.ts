#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const HELP = `
  npx @elberpg/ex-logger [file]

  Creates the file with your logger, ready to import in the whole app.
  Without a name it is logger.ts, inside src/ if that folder exists.
  It never replaces a file.
`;

const TEMPLATE = `import { createLogger, http } from '@elberpg/ex-logger';

export const L = createLogger({
  // Your own types: L.payment('Paid', { id: 25 })
  types: {
    payment: { icon: '💳' },
  },
  // Your own fields in what is sent. The console does not change.
  // prepare: log => ({ errorType: log.error?.name }),
  send: http({
    // In your .env file: EXPO_PUBLIC_LOGS_URL=https://my-api.com/logs
    url: process.env.EXPO_PUBLIC_LOGS_URL,
    headers: {
      // Authorization: 'Bearer …',
    },
    retry: 3,
  }),
});
`;

function main(args: string[]): void {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }
  if (!fs.existsSync('package.json')) throw new Error('there is no package.json here. Run this in the folder of your app.');

  const extension = fs.existsSync('tsconfig.json') ? 'ts' : 'js';
  const file = args[0] ?? path.join(fs.existsSync('src') ? 'src' : '', `logger.${extension}`);
  if (!/\.[jt]sx?$/.test(file)) throw new Error(`"${file}" must end in .ts or .js`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, TEMPLATE, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${file} already exists, so it was not changed.`);
    throw error;
  }

  console.log(`\n  Created ${file}\n\n  Use it anywhere in your app:\n\n    import { L } from './${path.basename(file).replace(/\.\w+$/, '')}';\n    L.info('Hello');\n`);
  const { dependencies = {} } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies?: Record<string, string> };
  if (!dependencies['@elberpg/ex-logger']) console.log('  Install the library too: npm install @elberpg/ex-logger\n');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`ex-logger: ${(error as Error).message}`);
  process.exitCode = 1;
}
