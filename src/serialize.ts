import type { PlainError } from './types';

const HIDDEN = '[hidden]';
const MAX_DEPTH = 6;
const MAX_ITEMS = 100;
const MAX_OBJECTS = 1000;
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

interface Walk {
  isPrivate: (key: string) => boolean;
  maxDepth: number;
  /** Objects that can still be copied. */
  left: number;
}

/**
 * Un evento o un componente de React enlaza con casi toda la app: copiarlo a fondo la congelaría.
 * Si hay demasiados objetos se copia otra vez con menos niveles, para que nada quede a medias.
 */
function limited<Result>(isPrivate: Walk['isPrivate'], copyWith: (walk: Walk) => Result): Result {
  for (let maxDepth = MAX_DEPTH; ; maxDepth--) {
    const walk: Walk = { isPrivate, maxDepth, left: MAX_OBJECTS };
    const result = copyWith(walk);
    if (walk.left >= 0 || maxDepth === 1) return result;
  }
}

/**
 * Copies a value into something JSON can hold. The copy is made at once, so the log keeps
 * the data as it was even if the app changes it later. It never throws.
 */
export function toPlain(value: unknown, isPrivate: Walk['isPrivate']): unknown {
  return limited(isPrivate, walk => copy(value, walk, 0, []));
}

/** The arguments of a call: each one keeps all its levels. */
export function toPlainArgs(args: unknown[], isPrivate: Walk['isPrivate']): unknown[] {
  return limited(isPrivate, walk => args.map(arg => copy(arg, walk, 0, []) ?? null));
}

function copy(value: unknown, walk: Walk, depth: number, parents: unknown[]): unknown {
  try {
    if (typeof value === 'string') return cut(value);
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
    if (value === undefined) return undefined;
    if (typeof value === 'function') return `[function ${value.name || 'anonymous'}]`;
    if (typeof value !== 'object') return String(value);
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return `[${nameOf(value)} ${value.byteLength} bytes]`;
    const element = value as { nodeType?: unknown; nodeName?: unknown; id?: unknown };
    // Un elemento de la página: por dentro solo tiene datos internos de React.
    if (typeof element.nodeType === 'number' && typeof element.nodeName === 'string') {
      return `[${element.nodeName.toLowerCase()}${typeof element.id === 'string' && element.id ? `#${element.id}` : ''}]`;
    }
    if (parents.includes(value)) return '[circular]';
    if (depth >= walk.maxDepth || --walk.left < 0) return Array.isArray(value) ? '[array]' : '[object]';

    const inside = [...parents, value];
    const next = (item: unknown) => copy(item, walk, depth + 1, inside);
    if (value instanceof Error) return copyError(value, walk, depth, parents);
    if (Array.isArray(value) || value instanceof Set) {
      const items = Array.isArray(value) ? value : [...value];
      const list = items.slice(0, MAX_ITEMS).map(item => next(item) ?? null);
      return items.length > MAX_ITEMS ? [...list, `… ${items.length - MAX_ITEMS} more`] : list;
    }
    if (typeof (value as { toJSON?: unknown }).toJSON === 'function') {
      return next((value as { toJSON(): unknown }).toJSON());
    }

    const entries = entriesOf(value);
    if (entries.length === 0 && nameOf(value) !== 'Object') return `[${nameOf(value)}]`;
    const result: Record<string, unknown> = {};
    for (const [key, read] of entries.slice(0, MAX_ITEMS)) {
      const item = safely(read);
      if (item === undefined) continue;
      result[key] = walk.isPrivate(key) && item !== null ? HIDDEN : next(item);
    }
    if (entries.length > MAX_ITEMS) result['…'] = `${entries.length - MAX_ITEMS} more`;
    return result;
  } catch {
    return '[unreadable]';
  }
}

const nameOf = (value: object): string => (value.constructor as { name?: string } | undefined)?.name || 'Object';

function safely(read: () => unknown): unknown {
  try {
    return read();
  } catch {
    return '[unreadable]';
  }
}

type Entry = [key: string, read: () => unknown];

/** Values are read later, so only the ones that are kept are read. */
function entriesOf(value: object): Entry[] {
  const object = value as Record<string, unknown>;
  // Headers, FormData, URLSearchParams y Map. Van antes que las claves propias: en React Native
  // sus campos están en una lista interna, y lo privado no se reconocería por su nombre.
  if (typeof object.entries === 'function' && typeof object.get === 'function') {
    return group((object.entries as () => Iterable<[unknown, unknown]>)());
  }
  if (typeof FormData !== 'undefined' && value instanceof FormData && Array.isArray(object._parts)) {
    return group(object._parts as [unknown, unknown][]);
  }
  const keys = Object.keys(value);
  if (keys.length > 0) return keys.map(key => [key, () => object[key]]);
  // En la web, Response no tiene claves propias.
  if (nameOf(value) === 'Response') return ['status', 'statusText', 'url'].map(key => [key, () => object[key]]);
  return [];
}

/** A field that is repeated, such as several files, becomes a list. */
function group(pairs: Iterable<[unknown, unknown]>): Entry[] {
  const fields = new Map<string, unknown[]>();
  for (const [name, item] of pairs) {
    const key = String(name);
    const items = fields.get(key);
    if (items) items.push(item);
    else fields.set(key, [item]);
  }
  return [...fields].map(([key, items]) => [key, () => (items.length === 1 ? items[0] : items)]);
}

function copyError(error: Error, walk: Walk, depth: number, parents: unknown[]): PlainError {
  const inside = [...parents, error];
  const next = (item: unknown) => copy(item, walk, depth + 1, inside);
  const result: PlainError = {
    name: String(safely(() => error.name)),
    message: cut(String(safely(() => error.message))),
  };
  const stack = safely(() => error.stack);
  if (typeof stack === 'string') result.stack = cut(stack);
  // Datos propios de algunos errores, como code o status.
  for (const [key, read] of entriesOf(error)) {
    if (!(key in result)) result[key] = walk.isPrivate(key) ? HIDDEN : next(safely(read));
  }
  const cause = safely(() => (error as { cause?: unknown }).cause);
  if (cause !== undefined && !('cause' in result)) result.cause = next(cause);
  return result;
}
