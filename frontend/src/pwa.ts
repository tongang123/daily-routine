import { registerSW } from 'virtual:pwa-register';
import { PUSH_EVENT, PUSH_SYNC_MESSAGE, type PushEventDetail } from './lib/pushEvents';

let started = false;

/**
 * Registers the injectManifest service worker (auto-updating) and relays push
 * messages from it to the page as a `routine:push` window event. Safe to call once on boot.
 */
export function initPwa(): void {
  if (started || import.meta.env.MODE === 'test') {
    return;
  }
  started = true;

  if (!('serviceWorker' in navigator)) {
    return;
  }

  navigator.serviceWorker.addEventListener('message', (event: MessageEvent) => {
    const data = event.data as
      | { type?: unknown; title?: unknown; body?: unknown; url?: unknown }
      | null
      | undefined;
    if (!data || data.type !== PUSH_SYNC_MESSAGE) {
      return;
    }
    const detail: PushEventDetail = {
      title: typeof data.title === 'string' ? data.title : '',
      body: typeof data.body === 'string' ? data.body : '',
      url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/today',
    };
    window.dispatchEvent(new CustomEvent<PushEventDetail>(PUSH_EVENT, { detail }));
  });

  registerSW({ immediate: true });
}
