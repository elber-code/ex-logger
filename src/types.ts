export type Level = 'debug' | 'info' | 'warn' | 'error';

export type BuiltInType = 'log' | 'debug' | 'info' | 'warn' | 'error';

/** What a destination receives. */
export interface LogEntry {
  /** Unique. If a log arrives twice after a retry, the id is the same. */
  id: string;
  /** ISO date. */
  time: string;
  /** Name of the method: `info`, `error` or one of yours, such as `payment`. */
  type: string;
  level: Level;
  /** Texts, numbers and other simple values of the call, joined. Empty if there are none. */
  message: string;
  /** Objects, lists and functions of the call: the value itself if there is one, a list if there are more. */
  data?: unknown;
  /** First error of the call. */
  error?: { name: string; message: string; stack?: string; [key: string]: unknown };
  context?: Record<string, unknown>;
  platform: string;
  /** The same for all the logs since the app was opened. */
  session: string;
  /** What `prepare` or an interceptor added. */
  [key: string]: unknown;
}

/**
 * Returns what to add to each log before it is sent: `log => ({ errorType: log.error?.name })`.
 * A field that already exists, such as `message`, is replaced.
 *
 * - `args`: what the call received, of any type and untouched.
 * - `extra`: what `L.with()` received, or `{}`.
 */
export type Prepare = (
  log: Readonly<LogEntry>,
  args: readonly unknown[],
  extra: Readonly<Record<string, unknown>>,
) => Fields | null | void;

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

/**
 * Receives each log, ready to be sent.
 *
 * - `args`: what the call received, of any type and untouched: `[1, 2]` in `L.error(1, 2)`.
 *   Private data is not hidden here, only in `log`.
 * - `extra`: what `L.with()` received, or `{}`.
 */
export type Send = (
  log: LogEntry,
  args: readonly unknown[],
  extra: Readonly<Record<string, unknown>>,
) => unknown;

/** Your own destination, for example `{ level: 'error', send: log => … }`. */
export interface Destination extends Filter {
  send: Send;
  /** Sends what is waiting. */
  flush?(): Promise<void>;
  stop?(): void;
}

/** Any object, but not a promise: nothing here waits. */
export type Fields = Record<string, unknown> | (object & { then?: undefined });

export type Context = Fields;
