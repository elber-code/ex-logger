import { batch, type BatchOptions } from './batch';
import { warnOnce } from './console';
import type { Destination, LogEntry } from './types';

type Headers = Record<string, string>;

export interface HttpOptions extends BatchOptions {
  /** Where the logs go. If it is empty, nothing is sent. */
  url: string | undefined;
  /** Headers of every request. Use a function if they change, such as a token that is renewed. */
  headers?: Headers | (() => Headers | Promise<Headers>);
  /** `POST` by default. */
  method?: string;
  /** Changes what is sent. `{ logs }` by default. A text is sent as it is; anything else, as JSON. */
  body?: (logs: LogEntry[]) => unknown;
  /** Longest wait for an answer, in ms. 10000 by default. */
  timeout?: number;
}

export class HttpError extends Error {
  constructor(readonly status: number, url: string, readonly retryAfter?: number) {
    super(`${url} answered ${status}`);
    this.name = 'HttpError';
  }
}

function readRetryAfter(response: Response): number | undefined {
  const value = response.headers?.get?.('retry-after');
  if (!value) return undefined;
  const wait = Number.isNaN(Number(value)) ? Date.parse(value) - Date.now() : Number(value) * 1000;
  return Number.isNaN(wait) ? undefined : Math.max(0, wait);
}

/** Sends the logs to a URL with `fetch`, in batches and with retries. */
export function http(options: HttpOptions): Destination {
  const { url, headers, method = 'POST', body = logs => ({ logs }), timeout = 10_000, ...rest } = options;
  if (!url) {
    warnOnce('http has no url, so nothing is sent');
    return { send() {} };
  }

  return batch(async (logs, { hidden }) => {
    const content = body(logs);
    const text = typeof content === 'string' ? content : JSON.stringify(content);
    const own = typeof headers === 'function' ? await headers() : headers;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...own },
        body: text,
        signal: abort.signal,
        // Deja terminar el envío al cerrar la página. Los navegadores lo limitan a 64 KB.
        ...(hidden && text.length < 60_000 ? { keepalive: true } : {}),
      });
      if (!response.ok) throw new HttpError(response.status, url, readRetryAfter(response));
    } finally {
      clearTimeout(timer);
    }
  }, { storageKey: `ex-logger:${url}`, ...rest });
}
