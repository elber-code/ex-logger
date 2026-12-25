export class HttpError extends Error {
  constructor(readonly status: number, url: string, readonly retryAfter?: number) {
    super(`${url || 'the server'} answered ${status}`);
    this.name = 'HttpError';
  }
}

function readRetryAfter(response: Response): number | undefined {
  const value = response.headers?.get?.('retry-after');
  if (!value) return undefined;
  const wait = Number.isNaN(Number(value)) ? Date.parse(value) - Date.now() : Number(value) * 1000;
  return Number.isNaN(wait) ? undefined : Math.max(0, wait);
}

/** `fetch` no lanza un error si el servidor contesta 500: sin esto, esos logs se darían por enviados. */
export function checkResponse(result: unknown, url?: string): void {
  const response = result as Response | null | undefined;
  if (typeof response !== 'object' || response === null) return;
  if (response.ok === false && typeof response.status === 'number') {
    throw new HttpError(response.status, url ?? response.url, readRetryAfter(response));
  }
}
