export type Visibility = 'visible' | 'hidden';

type Report = (error: unknown, fatal: boolean) => Promise<void> | undefined;

interface NodeProcess {
  versions?: { node?: string };
  on(event: 'uncaughtException', handler: (error: unknown) => void): void;
  off(event: 'uncaughtException', handler: (error: unknown) => void): void;
  listenerCount(event: 'uncaughtException'): number;
}

// Se lee de globalThis para que ningún empaquetador web intente reemplazarlo.
const node = (globalThis as { process?: NodeProcess }).process;
const isNode = typeof document === 'undefined' && Boolean(node?.versions?.node) && typeof node?.on === 'function';

export const platform: string = isNode ? 'node' : 'web';

/** Tells when the page is hidden or closed, and when it is back. */
export function onVisibility(listener: (state: Visibility) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => listener(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

/** Tells about errors nobody caught. */
export function onUncaught(listener: Report): () => void {
  if (isNode) return onNodeUncaught(listener);
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  const handleError = (event: ErrorEvent) => void listener(event.error ?? event.message, true);
  const handleRejection = (event: PromiseRejectionEvent) => void listener(event.reason, false);
  window.addEventListener('error', handleError);
  window.addEventListener('unhandledrejection', handleRejection);
  return () => {
    window.removeEventListener('error', handleError);
    window.removeEventListener('unhandledrejection', handleRejection);
  };
}

const MAX_WAIT = 2000;
// Un solo aviso para todos los loggers: con varios, Node creería que la app ya maneja el error.
const KEY = Symbol.for('@elberpg/ex-logger.uncaught');
const store = globalThis as { [KEY]?: { reports: Set<Report>; handler: (error: unknown) => void } | undefined };

/** Node closes at once after an error like this, so it waits a moment for the log to be sent. */
function onNodeUncaught(listener: Report): () => void {
  const current = (store[KEY] ??= watchNode());
  current.reports.add(listener);
  return () => {
    current.reports.delete(listener);
    if (current.reports.size > 0 || store[KEY] !== current) return;
    node!.off('uncaughtException', current.handler);
    store[KEY] = undefined;
  };
}

function watchNode() {
  const reports = new Set<Report>();
  let closing = false;
  const handler = (error: unknown) => {
    const sent = Promise.all([...reports].map(report => report(error, true)));
    // Si la app tiene su propio manejador, ella decide si se cierra.
    if (closing || node!.listenerCount('uncaughtException') > 1) return;
    closing = true;
    void Promise.race([sent, new Promise(resolve => setTimeout(resolve, MAX_WAIT))]).catch(() => {}).then(() => {
      node!.off('uncaughtException', handler);
      // Se lanza otra vez para que Node lo imprima y se cierre como siempre.
      setTimeout(() => { throw error; }, 0);
    });
  };
  node!.on('uncaughtException', handler);
  return { reports, handler };
}
