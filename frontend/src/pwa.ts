import { registerSW } from 'virtual:pwa-register';

let started = false;

/** Registers the injectManifest service worker (auto-updating). Safe to call once on boot. */
export function initPwa(): void {
  if (started || import.meta.env.MODE === 'test') {
    return;
  }
  started = true;

  if (!('serviceWorker' in navigator)) {
    return;
  }

  registerSW({ immediate: true });
}
