import { warnOnce } from './console';
import { onVisibility } from './platform';
import { checkResponse } from './response';
import type { Destination, Filter, LogEntry } from './types';

export interface RetryOptions {
  /** Attempts after the first one. 3 by default; 0 turns retries off. */
  times?: number;
  /** Wait before the first retry, in ms. It doubles every time. 1000 by default. */
  delay?: number;
  /** Longest wait, in ms. 30000 by default. */
  maxDelay?: number;
}

export interface LogStorage {
  getItem(key: string): string | null | Promise<string | null>;
  setItem(key: string, value: string): unknown;
}

export interface BatchOptions extends Filter {
  /** How many logs go together at most. 20 by default. */
  size?: number;
  /** How long a log waits for others, in ms. 5000 by default; errors do not wait. */
  every?: number;
  /** Retries when it fails. A number is the same as `{ times }`. */
  retry?: number | RetryOptions;
  /** Logs kept while there is no connection. After that, the oldest are dropped. 500 by default. */
  maxQueue?: number;
  /** Keeps the queue if the app closes, for example `AsyncStorage`. Without it, in memory. */
  storage?: LogStorage;
  /** Name of the queue inside `storage`. Needed if two destinations use the same URL. */
  storageKey?: string;
  /** Called when a batch fails. `dropped` says whether its logs are lost or still waiting. */
  onError?: (error: unknown, logs: LogEntry[], dropped: boolean) => void;
}

interface Failure {
  status?: number;
  response?: { status?: number };
  retryAfter?: number;
}

const statusOf = (error: unknown): number | undefined =>
  (error as Failure | undefined)?.status ?? (error as Failure | undefined)?.response?.status;

/** Without a status there was no answer: no connection, or a timeout. */
const canRetry = (status: number | undefined) =>
  status === undefined || status === 408 || status === 425 || status === 429 || status >= 500;

/**
 * Turns a function that sends a list of logs into a destination, with a queue and retries.
 * If the function throws, or returns a `fetch` response that failed, it is tried again.
 * `http` is made with this.
 */
export function batch(
  send: (logs: LogEntry[], info: { hidden: boolean }) => unknown,
  options: BatchOptions = {},
): Destination {
  const { level, only, every = 5000, maxQueue = 500, storage, storageKey = 'ex-logger', onError } = options;
  const size = Math.max(1, options.size ?? 20);
  const { times = 3, delay = 1000, maxDelay = 30_000 } =
    typeof options.retry === 'number' ? { times: options.retry } : options.retry ?? {};

  let queue: LogEntry[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let wake: (() => void) | undefined;
  let hidden = false;
  let stopped = false;

  // --- Guardado ---
  let loaded = !storage;
  let saving = false;
  let dirty = false;
  const save = async () => {
    dirty = true;
    if (!storage || !loaded || saving) return;
    saving = true;
    try {
      while (dirty) {
        dirty = false;
        await storage.setItem(storageKey, JSON.stringify(queue));
      }
    } catch (error) {
      warnOnce('could not save the pending logs', error);
    } finally {
      saving = false;
    }
  };
  const load = async () => {
    try {
      const saved: unknown = JSON.parse((await storage!.getItem(storageKey)) ?? '[]');
      if (Array.isArray(saved) && saved.length > 0) {
        queue = [...(saved as LogEntry[]), ...queue].slice(-maxQueue);
        void flush();
      }
    } catch (error) {
      warnOnce('could not read the pending logs', error);
    }
    loaded = true;
    if (dirty) void save();
  };

  // --- Envío ---
  const schedule = (wait: number, keepAlive = true) => {
    if (timer !== undefined || stopped) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, wait);
    // En Node, una cola sin conexión no debe impedir que el proceso termine.
    if (!keepAlive) (timer as { unref?(): void }).unref?.();
  };

  const pause = (ms: number) =>
    new Promise<void>(resolve => {
      const waiting = setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(waiting);
        resolve();
      };
    });

  /** `true` if the batch is done with, sent or not. `false` if there is no connection. */
  const deliver = async (logs: LogEntry[]): Promise<boolean> => {
    for (let attempt = 0; ; attempt++) {
      try {
        checkResponse(await send(logs, { hidden }));
        return true;
      } catch (error) {
        const status = statusOf(error);
        if (attempt < times && canRetry(status) && !stopped) {
          const wait = (error as Failure | undefined)?.retryAfter ?? delay * 2 ** attempt * (1 + Math.random() * 0.2);
          await pause(Math.min(wait, maxDelay));
          continue;
        }
        const dropped = status !== undefined;
        warnOnce(dropped ? 'the logs were rejected' : 'could not send the logs, they are kept to try again', error);
        try {
          onError?.(error, logs, dropped);
        } catch (failure) {
          warnOnce('onError failed', failure);
        }
        return dropped;
      }
    }
  };

  const run = async () => {
    while (queue.length > 0) {
      const logs = queue.slice(0, size);
      if (!(await deliver(logs))) {
        running = undefined;
        schedule(maxDelay, false);
        return;
      }
      const done = new Set(logs);
      queue = queue.filter(log => !done.has(log));
      void save();
    }
    running = undefined;
  };

  const flush = (): Promise<void> => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    // El envío empieza antes de asignarse, así que se difiere para no pisar `running`.
    return (running ??= Promise.resolve().then(run));
  };

  const unsubscribe = onVisibility(state => {
    hidden = state === 'hidden';
    wake?.();
    if (queue.length > 0) void flush();
  });

  if (storage) void load();

  return {
    ...(level ? { level } : {}),
    ...(only ? { only } : {}),
    send(log) {
      if (stopped) return;
      queue.push(log);
      if (queue.length > maxQueue) queue.splice(0, queue.length - maxQueue);
      void save();
      if (queue.length >= size || log.level === 'error') void flush();
      else schedule(every);
    },
    flush,
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      wake?.();
      unsubscribe();
    },
  };
}
