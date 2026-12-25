export type ConsoleMethod = 'log' | 'debug' | 'info' | 'warn' | 'error';
export const CONSOLE_METHODS: ConsoleMethod[] = ['log', 'debug', 'info', 'warn', 'error'];

type Print = (...args: unknown[]) => void;

interface Capture {
  originals: Record<ConsoleMethod, Print>;
  release(): void;
}

// En `globalThis` y no en el módulo: al guardar el archivo en desarrollo se vuelve a
// ejecutar, y sin esto la consola quedaría envuelta dos veces.
const KEY = Symbol.for('@elberpg/ex-logger.console');
const store = globalThis as { [KEY]?: Capture | undefined };

/** Prints without passing through the capture. */
export function print(method: ConsoleMethod, args: unknown[]): void {
  const target = store[KEY]?.originals[method] ?? console[method] ?? console.log;
  target.apply(console, args);
}

export function captureConsole(listener: (method: ConsoleMethod, args: unknown[]) => void): () => void {
  store[KEY]?.release();
  const originals = {} as Capture['originals'];
  const wrappers = {} as Capture['originals'];
  let busy = false;
  for (const method of CONSOLE_METHODS) {
    originals[method] = console[method];
    wrappers[method] = (...args) => {
      originals[method].apply(console, args);
      // Si procesar el log imprime algo, ese texto no se vuelve a procesar.
      if (busy) return;
      busy = true;
      try {
        listener(method, args);
      } finally {
        busy = false;
      }
    };
    console[method] = wrappers[method];
  }
  const release = () => {
    if (store[KEY]?.release !== release) return;
    store[KEY] = undefined;
    for (const method of CONSOLE_METHODS) {
      // Si otra herramienta envolvió la consola después, no se le quita lo suyo.
      if (console[method] === wrappers[method]) console[method] = originals[method];
    }
    listener = () => {};
  };
  store[KEY] = { originals, release };
  return release;
}

const warned = new Set<string>();

/** Problems of the logger itself. Once each, so they do not fill the console. */
export function warnOnce(message: string, error?: unknown): void {
  if (warned.has(message)) return;
  warned.add(message);
  const detail = error === undefined ? '' : `: ${error instanceof Error ? error.message : String(error)}`;
  print('warn', [`[ex-logger] ${message}${detail}`]);
}
