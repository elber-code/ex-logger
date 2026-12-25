import { AppState, Platform } from 'react-native';
import type { Visibility } from './platform';

export type { Visibility } from './platform';

export const platform: string = Platform.OS;

export function onVisibility(listener: (state: Visibility) => void): () => void {
  const subscription = AppState.addEventListener('change', state => {
    if (state === 'active') listener('visible');
    else if (state === 'background') listener('hidden');
  });
  return () => subscription.remove();
}

type Handler = (error: unknown, fatal?: boolean) => void;

interface NativeGlobals {
  ErrorUtils?: { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };
  HermesInternal?: {
    enablePromiseRejectionTracker?(options: {
      allRejections: boolean;
      onUnhandled(id: number, error: unknown): void;
      onHandled(id: number): void;
    }): void;
  };
}

export function onUncaught(listener: (error: unknown, fatal: boolean) => unknown): () => void {
  const { ErrorUtils, HermesInternal } = globalThis as NativeGlobals;
  let active = true;

  const previous = ErrorUtils?.getGlobalHandler();
  ErrorUtils?.setGlobalHandler((error, fatal) => {
    if (active) listener(error, Boolean(fatal));
    previous?.(error, fatal);
  });

  // React Native solo rastrea promesas sin catch en desarrollo, y no deja sumar otro
  // rastreador: este lo reemplaza y repite su aviso para no perderlo.
  HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (id, error) => {
      if (active) listener(error, false);
      if (__DEV__) console.error(`Uncaught (in promise, id: ${id})`, error);
    },
    onHandled: () => {},
  });

  return () => {
    active = false;
  };
}
