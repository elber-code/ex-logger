export type Visibility = 'visible' | 'hidden';

export const platform: string = typeof document === 'undefined' ? 'node' : 'web';

/** Tells when the page is hidden or closed, and when it is back. */
export function onVisibility(listener: (state: Visibility) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => listener(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
  document.addEventListener('visibilitychange', handler);
  return () => document.removeEventListener('visibilitychange', handler);
}

/** Tells about errors nobody caught. */
export function onUncaught(listener: (error: unknown, fatal: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
  const handleError = (event: ErrorEvent) => listener(event.error ?? event.message, true);
  const handleRejection = (event: PromiseRejectionEvent) => listener(event.reason, false);
  window.addEventListener('error', handleError);
  window.addEventListener('unhandledrejection', handleRejection);
  return () => {
    window.removeEventListener('error', handleError);
    window.removeEventListener('unhandledrejection', handleRejection);
  };
}
