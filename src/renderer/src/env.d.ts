/// <reference types="vite/client" />
import type { GymBridge } from '@shared/ipc/contracts';

declare global {
  interface Window {
    /** Exposed only by sandboxed Electron preload; undefined in standalone browsers. */
    gym?: GymBridge;
  }
}

export {};
