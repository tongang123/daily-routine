/**
 * Message/event names shared between the service worker, the page bootstrap and
 * the React app. Kept dependency-free so the service worker bundle can import it.
 */

/** Message a service worker posts to window clients after showing a push notification. */
export const PUSH_SYNC_MESSAGE = 'daily-routine:push';

/** Window event dispatched on the page whenever the service worker reports a push. */
export const PUSH_EVENT = 'routine:push';

export interface PushEventDetail {
  title: string;
  body: string;
  url: string;
}
