#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const HELP = `
  npx @elberpg/ex-logger [file]

  Creates the file with your logger, ready to import in the whole app.
  Without a name it is logger.ts, inside src/ if that folder exists.
  It never replaces a file.
`;

// Solo Expo lee EXPO_PUBLIC_… del .env. En otro proyecto la URL quedaría vacía sin que se note.
const EXPO_URL = `// In your .env file: EXPO_PUBLIC_LOGS_URL=https://my-api.com/logs
    url: process.env.EXPO_PUBLIC_LOGS_URL,`;
const PLAIN_URL = `// Where your logs go, such as https://my-api.com/logs. While it is empty, nothing is sent.
    url: '',`;

const template = (expo: boolean): string => `import { createLogger, http } from '@elberpg/ex-logger';

export const L = createLogger({
  // Your own types: L.payment('Paid', { id: 25 })
  types: {
    payment: { icon: '💳' },
  },
  // Your own fields in what is sent. The console does not change.
  // prepare: () => ({ name: 'my-app' }),
  // It can also be your own function: send: log => myService(log),
  send: http({
    ${expo ? EXPO_URL : PLAIN_URL}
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

  const { dependencies = {}, type } = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { dependencies?: Record<string, string>; type?: string };
  const extension = fs.existsSync('tsconfig.json') ? 'ts' : 'js';
  const file = args[0] ?? path.join(fs.existsSync('src') ? 'src' : '', `logger.${extension}`);
  if (!/\.[jt]sx?$/.test(file)) throw new Error(`"${file}" must end in .ts or .js`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, template('expo' in dependencies), { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Error(`${file} already exists, so it was not changed.`);
    throw error;
  }

  // Con "type": "module", Node exige la extensión; los demás también la aceptan.
  const name = path.basename(file);
  const from = type === 'module' && name.endsWith('.js') ? name : name.replace(/\.\w+$/, '');
  console.log(`\n  Created ${file}\n\n  Use it anywhere in your app:\n\n    import { L } from './${from}';\n    L.info('Hello');\n`);
  if (!dependencies['@elberpg/ex-logger']) console.log('  Install the library too: npm install @elberpg/ex-logger\n');
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`ex-logger: ${(error as Error).message}`);
  process.exitCode = 1;
}
