import { captureConsole, print, warnOnce, type ConsoleMethod } from './console';
import { onUncaught, platform } from './platform';
import { checkResponse } from './response';
import { PRIVATE_KEYS, createRedactor, toPlain, toPlainArgs } from './serialize';
import type { BuiltInType, Destination, Fields, Filter, Interceptor, Level, LogEntry, LogType, Prepare, Print } from './types';

export type LogMethod = (...args: unknown[]) => void;

export interface LoggerActions<T extends string> {
  /** A logger that adds this data to its logs: `L.with({ screen: 'Home' })`. */
  with(extra: Fields): Logger<T>;
  /** Adds data to all the logs from now on, for example after signing in. `undefined` removes it. */
  setExtra(extra: Fields): void;
  /** Sends now what is waiting. */
  flush(): Promise<void>;
  /** Stops sending and gives the console back. */
  stop(): void;
}

export type Logger<T extends string = never> = Record<BuiltInType | T, LogMethod> & LoggerActions<T>;

export interface LoggerOptions<T extends string = never> {
  /** Your own types: `{ payment: { icon: '💳' } }` gives you `L.payment()`. */
  types?: Record<T, LogType> & Partial<Record<BuiltInType, LogType>>;
  /**
   * Where the logs go: `http()`, your own function `log => …`, `batch(logs => …)` for your own
   * with a queue and retries, or a list of them. `false` sends nothing: `!__DEV__ && http()`.
   */
  send?: SendTarget | Off | (SendTarget | Off)[];
  /** Adds your own fields to every log before it is sent. The console does not change. */
  prepare?: Prepare;
  /** Receives every log before it is sent, to look at it, change it or discard it. */
  intercept?: Interceptor | Interceptor[];
  /**
   * Prints in the console. `false` turns it off, a level prints from there up, and a function
   * prints your way: `(type, args, extra) => …`. `true` by default.
   */
  console?: boolean | Level | Print;
  /** Ignores the logs below this level, in the console and in what is sent. */
  level?: Level;
  /** Data for all the logs. A function is read on every log. */
  extra?: Fields | (() => Fields);
  /** More private keys to hide in what is sent, besides the usual ones. `false` hides nothing. */
  redact?: string[] | false;
  /** Also sends what the app prints with `console`. */
  captureConsole?: boolean;
  /** Also sends errors nobody caught. */
  captureErrors?: boolean;
}

type Off = false | null | undefined;

export type SendTarget = Destination | ((log: LogEntry) => unknown);

const LEVELS: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const BUILT_IN: Record<BuiltInType, Level> = { log: 'info', debug: 'debug', info: 'info', warn: 'warn', error: 'error' };
const RESERVED = ['with', 'setExtra', 'flush', 'stop'];

const isBuiltIn = (type: string): type is BuiltInType => Object.prototype.hasOwnProperty.call(BUILT_IN, type);
const toList = <Item>(value: Item | Item[] | undefined): Item[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value];
const createId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const session = createId();

function checkLevel(level: unknown, where: string): void {
  if (level !== undefined && !(String(level) in LEVELS)) {
    throw new Error(`[ex-logger] Unknown level "${String(level)}" in ${where}. Use one of: ${Object.keys(LEVELS).join(', ')}.`);
  }
}

export function createLogger<T extends string = never>(options: LoggerOptions<T> = {}): Logger<T> {
  const { level = 'debug', console: output = true } = options;
  const types = new Map<string, Required<Pick<LogType, 'level'>> & LogType>();
  for (const type of Object.keys(BUILT_IN) as BuiltInType[]) types.set(type, { level: BUILT_IN[type] });
  for (const [type, config] of Object.entries((options.types ?? {}) as Record<string, LogType>)) {
    if (RESERVED.includes(type)) throw new Error(`[ex-logger] "${type}" is already used by the logger. Choose another name for that type.`);
    checkLevel(config.level, `types.${type}`);
    types.set(type, { ...config, level: config.level ?? types.get(type)?.level ?? 'info' });
  }
  checkLevel(level, 'level');
  if (typeof output === 'string') checkLevel(output, 'console');

  const targets = toList(options.send).filter(target => target !== false && target !== null && target !== undefined);
  const destinations = targets.map((target): Destination => (typeof target === 'function' ? { send: target } : target));
  for (const target of destinations) {
    if (typeof target?.send !== 'function') {
      throw new Error('[ex-logger] Each send must be a function, http(), batch() or an object with a send function.');
    }
    const { level: minimum, only } = target;
    checkLevel(minimum, 'send');
    const unknown = only?.find(type => !types.has(type));
    if (unknown) throw new Error(`[ex-logger] Unknown type "${unknown}" in only. Use one of: ${[...types.keys()].join(', ')}.`);
  }
  const interceptors = toList(options.intercept);
  const isPrivate = options.redact === false ? () => false : createRedactor([...PRIVATE_KEYS, ...(options.redact ?? [])]);
  let shared: Fields = {};
  let reporting = false;

  const accepts = ({ level: minimum, only }: Filter, type: string, current: Level) =>
    (minimum === undefined || LEVELS[current] >= LEVELS[minimum]) && (only === undefined || only.includes(type));

  const readExtra = (own: Fields): Record<string, unknown> => {
    const base = typeof options.extra === 'function' ? options.extra() : options.extra;
    return { ...base, ...shared, ...own };
  };

  function show(type: string, args: unknown[], own: Fields): void {
    const { level: current, icon } = types.get(type)!;
    if (typeof output === 'function') {
      // Lo que imprima esta función es el mismo log: captureConsole no debe enviarlo otra vez.
      const before = reporting;
      reporting = true;
      try {
        output(type, args, readExtra(own));
      } catch (failure) {
        warnOnce('your console function failed', failure);
      } finally {
        reporting = before;
      }
      return;
    }
    if (output === false || (typeof output === 'string' && LEVELS[current] < LEVELS[output])) return;
    const method: ConsoleMethod = isBuiltIn(type) ? type : current === 'info' ? 'log' : current;
    const label = isBuiltIn(type) ? icon : [icon, `[${type}]`].filter(Boolean).join(' ');
    print(method, label ? [label, ...args] : args);
  }

  function emit(type: string, args: unknown[], own: Fields): void {
    const { level: current } = types.get(type)!;
    const targets = destinations.filter(target => accepts(target, type, current));
    if (targets.length === 0 && interceptors.length === 0) return;

    const extra = readExtra(own);
    const plainExtra = toPlain(extra, isPrivate) as Record<string, unknown>;

    let log: LogEntry = {
      id: createId(),
      type,
      args: toPlainArgs(args, isPrivate),
      ...(Object.keys(plainExtra).length > 0 ? { extra: plainExtra } : {}),
      level: current,
      time: new Date().toISOString(),
      platform,
      session,
    };
    if (options.prepare) {
      try {
        log = { ...log, ...(toPlain(options.prepare(log, args, extra) ?? {}, isPrivate) as Partial<LogEntry>) };
      } catch (failure) {
        // Si falla, el log se envía sin lo agregado: es mejor que perderlo.
        warnOnce('prepare failed', failure);
      }
    }
    for (const intercept of interceptors) {
      const result = intercept(log);
      if (result === false || result === null) return;
      if (result) log = result;
    }
    for (const target of targets) {
      try {
        // Un destino propio puede ser async: su error tampoco debe llegar a la app.
        Promise.resolve(target.send(log)).then(result => checkResponse(result)).catch(failure => warnOnce('a destination failed', failure));
      } catch (failure) {
        warnOnce('a destination failed', failure);
      }
    }
  }

  /** A log must never break the app. */
  function handle(type: string, args: unknown[], own: Fields, visible: boolean): void {
    if (LEVELS[types.get(type)!.level] < LEVELS[level]) return;
    if (visible) show(type, args, own);
    try {
      emit(type, args, own);
    } catch (failure) {
      warnOnce('could not process a log', failure);
    }
  }

  const cleanups: (() => void)[] = [];
  if (options.captureConsole) {
    cleanups.push(captureConsole((method, args) => {
      if (!reporting) handle(method, args, {}, false);
    }));
  }
  if (options.captureErrors) {
    cleanups.push(onUncaught((error, fatal) => {
      handle('error', [error], { uncaught: true, fatal }, false);
      // El sistema imprime el mismo error justo después: así no se envía dos veces.
      reporting = true;
      setTimeout(() => { reporting = false; }, 0);
      return fatal ? flush() : undefined;
    }));
  }

  const flush = async () => {
    await Promise.all(destinations.map(target => target.flush?.()));
  };

  function build(own: Fields): Logger<T> {
    const logger: Record<string, unknown> = {
      with: (extra: Fields) => build({ ...own, ...extra }),
      setExtra: (extra: Fields) => { shared = { ...shared, ...extra }; },
      flush,
      stop: () => {
        for (const cleanup of cleanups.splice(0)) cleanup();
        for (const target of destinations.splice(0)) target.stop?.();
      },
    };
    for (const type of types.keys()) logger[type] = (...args: unknown[]) => handle(type, args, own, true);
    return logger as Logger<T>;
  }
  return build({});
}
