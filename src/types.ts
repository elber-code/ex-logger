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
  /** Texts, numbers and booleans of the call, joined. */
  message: string;
  /** Objects of the call: the object itself if there is one, a list if there are more. */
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
 * A field that already exists, such as `message`, is replaced. `args` is what the call received,
 * untouched, for example to check the class of an error.
 */
export type Prepare = (log: Readonly<LogEntry>, args: readonly unknown[]) => Record<string, unknown> | null | void;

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

export interface Destination extends Filter {
  send(log: LogEntry): unknown;
  /** Sends what is waiting. */
  flush?(): Promise<void>;
  stop?(): void;
}

export type Context = Record<string, unknown>;
