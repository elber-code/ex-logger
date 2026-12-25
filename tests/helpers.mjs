import http from 'node:http';
import { createRequire } from 'node:module';

export const library = createRequire(import.meta.url)('../lib/index.cjs');
export const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Servidor de verdad. `answers` son los códigos que contesta, en orden; después, 200. */
export async function createServer(answers = [], extraHeaders = {}) {
  const requests = [];
  const server = http.createServer((request, response) => {
    let text = '';
    request.on('data', part => { text += part; });
    request.on('end', () => {
      const status = answers.shift() ?? 200;
      requests.push({ status, method: request.method, headers: request.headers, text, at: Date.now() });
      if (status === 0) return; // no contesta nunca
      response.writeHead(status, extraHeaders).end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/logs`,
    port,
    requests,
    /** Mensajes de los envíos que el servidor aceptó. */
    received: () => requests.filter(item => item.status === 200).flatMap(item => JSON.parse(item.text).logs.map(log => log.args[0])),
    close: () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); },
  };
}

/** Guarda lo que se imprime mientras corre `action`. */
export async function capturePrints(action) {
  const prints = [];
  const originals = {};
  for (const method of ['log', 'debug', 'info', 'warn', 'error']) {
    originals[method] = console[method];
    console[method] = (...args) => prints.push([method, ...args]);
  }
  try {
    await action();
  } finally {
    Object.assign(console, originals);
  }
  return prints;
}

export function createStorage(initial = {}) {
  const data = { ...initial };
  return { data, getItem: async key => data[key] ?? null, setItem: async (key, value) => { await wait(1); data[key] = value; } };
}
