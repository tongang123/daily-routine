import { PUSH_EVENT, PUSH_SYNC_MESSAGE } from './pushEvents';
import type { PushEventDetail } from './pushEvents';

export { PUSH_EVENT, PUSH_SYNC_MESSAGE };
export type { PushEventDetail };

export type PushPlatform = 'ios' | 'android' | 'desktop';

export type PushEnvironmentKind =
  | 'ready'
  | 'ios-install-required'
  | 'ios-version-unsupported'
  | 'unsupported'
  | 'insecure';

export interface PushEnvironment {
  kind: PushEnvironmentKind;
  platform: PushPlatform;
}

/** Thrown by subscribeThisBrowser when the user blocks or dismisses the permission prompt. */
export class PushPermissionError extends Error {
  permission: NotificationPermission | 'default';

  constructor(permission: NotificationPermission | 'default') {
    super(
      permission === 'denied'
        ? 'Notifications are blocked for this site.'
        : 'Notifications were not allowed on this device.',
    );
    this.name = 'PushPermissionError';
    this.permission = permission;
  }
}

function currentUserAgent(): string {
  return typeof navigator === 'undefined' ? '' : navigator.userAgent || '';
}

function detectPlatform(ua: string): PushPlatform {
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return 'ios';
  }
  // iPadOS 13+ reports a Mac desktop user agent; multi-touch betrays the iPad.
  if (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 1) {
    return 'ios';
  }
  if (/Android/i.test(ua)) {
    return 'android';
  }
  return 'desktop';
}

function isStandalone(): boolean {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches
    ) {
      return true;
    }
  } catch {
    // fall through to navigator.standalone
  }
  return (
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function iosVersion(ua: string): { major: number; minor: number } | null {
  const match = /OS (\d+)[_.](\d+)/i.exec(ua);
  if (!match) {
    return null;
  }
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function hasPushApis(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  return (
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    typeof window.Notification?.requestPermission === 'function'
  );
}

/**
 * Decides whether this browser/device can subscribe to Web Push right now and,
 * if not, why — so the UI can show instructions instead of a dead button.
 */
export function detectPushEnvironment(): PushEnvironment {
  const ua = currentUserAgent();
  const platform = detectPlatform(ua);

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return { kind: 'insecure', platform };
  }

  if (platform === 'ios') {
    const version = iosVersion(ua);
    const standalone = isStandalone();

    // iPhones/iPods (and iPads on older UAs) carry their iOS version.
    if (version && (version.major < 16 || (version.major === 16 && version.minor < 4))) {
      return { kind: 'ios-version-unsupported', platform };
    }
    if (!standalone) {
      return { kind: 'ios-install-required', platform };
    }
    if (hasPushApis()) {
      return { kind: 'ready', platform };
    }
    // Installed, but no push APIs: an iPad on a desktop UA below iOS 16.4.
    return { kind: 'ios-version-unsupported', platform };
  }

  return { kind: hasPushApis() ? 'ready' : 'unsupported', platform };
}

/** Converts a base64url VAPID public key into bytes for `pushManager.subscribe`. */
export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.trim();
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const base64 = (normalized + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }
  return output;
}

/** Returns this page's service worker registration, registering `/sw.js` if needed. */
export async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) {
      return existing;
    }
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

/** Reads the existing push subscription without registering a worker or prompting. */
export async function getExistingSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration || !registration.pushManager) {
      return null;
    }
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/**
 * Must be called from a user gesture. Requests permission, makes sure the service
 * worker is registered, subscribes with the VAPID public key and returns the
 * subscription JSON ready to POST to the API.
 */
export async function subscribeThisBrowser(publicKey: string): Promise<PushSubscriptionJSON> {
  if (!hasPushApis()) {
    throw new Error('This browser does not support push notifications.');
  }

  let permission: NotificationPermission;
  if (window.Notification.permission === 'granted') {
    permission = 'granted';
  } else {
    permission = await window.Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new PushPermissionError(permission === 'denied' ? 'denied' : 'default');
  }

  const registration = await getRegistration();
  if (!registration) {
    throw new Error(
      'The background service could not be started. Reload the page and try again.',
    );
  }

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }
  return subscription.toJSON();
}

/** Unsubscribes this browser from push and returns the endpoint that was removed. */
export async function unsubscribeThisBrowser(): Promise<string | null> {
  const subscription = await getExistingSubscription();
  if (!subscription) {
    return null;
  }
  const endpoint = subscription.endpoint;
  try {
    await subscription.unsubscribe();
  } catch {
    // Already gone on the browser side; the caller still needs the endpoint to clean up the server.
  }
  return endpoint;
}
