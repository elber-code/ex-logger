export type Level = 'debug' | 'info' | 'warn' | 'error';

export type BuiltInType = 'log' | 'debug' | 'info' | 'warn' | 'error';

/** What is sent. */
export interface LogEntry {
  /** Unique. If a log arrives twice after a retry, the id is the same. */
  id: string;
  /** Name of the method: `info`, `error` or one of yours, such as `payment`. */
  type: string;
  /** What the call received, in the same order: `[1, 2]` in `L.error(1, 2)`. Ready for JSON, with private data hidden. */
  args: unknown[];
  /** What `L.with()`, `L.setExtra()` and `extra` gave, together. Only if there is any. */
  extra?: Record<string, unknown>;
  level: Level;
  /** ISO date. */
  time: string;
  platform: string;
  /** The same for all the logs since the app was opened. */
  session: string;
  /** What `prepare` or an interceptor added. */
  [key: string]: unknown;
}

/** An error inside `args`. It also keeps its own data, such as `code`. */
export interface PlainError {
  name: string;
  message: string;
  stack?: string;
  [key: string]: unknown;
}

/**
 * Returns what to add to each log before it is sent: `(log, args, extra) => ({ name: 'shop' })`.
 * A field that already exists is replaced.
 *
 * - `args` and `extra`: the same as in the log, but untouched: an error is still an `Error`.
 */
export type Prepare = (
  log: Readonly<LogEntry>,
  args: readonly unknown[],
  extra: Readonly<Record<string, unknown>>,
) => Fields | null | void;

/**
 * Prints the logs your way, instead of the usual console. An empty function prints nothing.
 * `args` and `extra` are untouched.
 */
export type Print = (type: string, args: readonly unknown[], extra: Readonly<Record<string, unknown>>) => void;

export interface LogType {
  /** How serious it is. `info` by default. */
  level?: Level;
  /** Shown in the console before the name. */
  icon?: string;
}

/**
 * Receives every log before it is sent. Return a log to change it, or `false` to discard it.
 * With no return, the log goes on as it is.
 */
export type Interceptor = (log: LogEntry) => LogEntry | false | null | void;

export interface Filter {
  /** Only logs of this level or a more serious one. */
  level?: Level;
  /** Only these types, for example `['error', 'payment']`. */
  only?: string[];
}

/** Your own destination, for example `{ level: 'error', send: log => … }`. */
export interface Destination extends Filter {
  send(log: LogEntry): unknown;
  /** Sends what is waiting. */
  flush?(): Promise<void>;
  stop?(): void;
}

/** Any object, but not a promise: nothing here waits. */
export type Fields = Record<string, unknown> | (object & { then?: undefined });
