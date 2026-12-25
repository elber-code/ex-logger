import type { LogEntry } from './types';

const HIDDEN = '[hidden]';
const MAX_DEPTH = 6;
const MAX_ITEMS = 100;
const MAX_TEXT = 10_000;

export const PRIVATE_KEYS = [
  'password', 'passwd', 'contraseña', 'contrasena', 'token', 'secret',
  'authorization', 'cookie', 'apikey', 'privatekey', 'cardnumber', 'cvv', 'cvc',
];

function normalize(key: string): string {
  return key.toLowerCase().replace(/[-_\s]/g, '');
}

/** `token` also hides `accessToken` and `access_token`. */
export function createRedactor(keys: string[]): (key: string) => boolean {
  const names = keys.map(normalize).filter(Boolean);
  return key => {
    const name = normalize(key);
    return names.some(item => name.endsWith(item));
  };
}

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

/**
 * Copies a value into something JSON can hold. The copy is made at once, so the log keeps
 * the data as it was even if the app changes it later. It never throws.
 */
export function toPlain(value: unknown, isPrivate: (key: string) => boolean, depth = 0, parents: unknown[] = []): unknown {
  try {
    if (typeof value === 'string') return cut(value);
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (value === undefined) return undefined;
    if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
    if (typeof value !== 'object') return String(value);
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (parents.includes(value)) return '[circular]';
    if (depth >= MAX_DEPTH) return Array.isArray(value) ? '[array]' : '[object]';

    const inside = [...parents, value];
    const next = (item: unknown) => toPlain(item, isPrivate, depth + 1, inside);
    if (value instanceof Error) return toPlainError(value, isPrivate, depth, parents);
    if (Array.isArray(value) || value instanceof Set) {
      const items = [...value];
      const list = items.slice(0, MAX_ITEMS).map(item => next(item) ?? null);
      return items.length > MAX_ITEMS ? [...list, `… ${items.length - MAX_ITEMS} more`] : list;
    }
    if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
      return next((value as { toJSON(): unknown }).toJSON());
    }

    const entries: [string, unknown][] = value instanceof Map
      ? [...value].map(([key, item]) => [String(key), item])
      : Object.keys(value).map(key => [key, read(value, key)]);
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries.slice(0, MAX_ITEMS)) {
      if (item === undefined) continue;
      result[key] = isPrivate(key) && item !== null ? HIDDEN : next(item);
    }
    if (entries.length > MAX_ITEMS) result['…'] = `${entries.length - MAX_ITEMS} more`;
    return result;
  } catch {
    return '[unreadable]';
  }
}

function read(value: object, key: string): unknown {
  try {
    return (value as Record<string, unknown>)[key];
  } catch {
    return '[unreadable]';
  }
}

export function toPlainError(
  error: Error,
  isPrivate: (key: string) => boolean,
  depth = 0,
  parents: unknown[] = [],
): NonNullable<LogEntry['error']> {
  const inside = [...parents, error];
  const result: NonNullable<LogEntry['error']> = { name: String(error.name), message: cut(String(error.message)) };
  if (typeof error.stack === 'string') result.stack = cut(error.stack);
  // Datos propios de algunos errores, como code o status.
  for (const key of Object.keys(error)) {
    if (!(key in result)) result[key] = isPrivate(key) ? HIDDEN : toPlain(read(error, key), isPrivate, depth + 1, inside);
  }
  const { cause } = error as { cause?: unknown };
  if (cause !== undefined && !('cause' in result)) result.cause = toPlain(cause, isPrivate, depth + 1, inside);
  return result;
}
