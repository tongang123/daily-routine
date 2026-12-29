import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PUSH_EVENT,
  PUSH_SYNC_MESSAGE,
  detectPushEnvironment,
  urlBase64ToUint8Array,
  type PushEnvironment,
} from './push';

const IPHONE_16_3 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.3 Mobile/15E148 Safari/604.1';
const IPHONE_16_4 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.4 Mobile/15E148 Safari/604.1';
const IPHONE_17_1 =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';
const IPADOS_DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const MAC_SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const WINDOWS_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const originalDescriptors = new Map<string, PropertyDescriptor | undefined>();

function defineNavigator(name: string, value: unknown): void {
  if (!originalDescriptors.has(name)) {
    originalDescriptors.set(name, Object.getOwnPropertyDescriptor(navigator, name));
  }
  Object.defineProperty(navigator, name, { configurable: true, value });
}

function setUserAgent(ua: string): void {
  defineNavigator('userAgent', ua);
}

function setSecureContext(secure: boolean): void {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: secure });
}

function setStandalone(standalone: boolean): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('standalone') ? standalone : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function withPushApis(): void {
  defineNavigator('serviceWorker', {});
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal(
    'Notification',
    class Notification {
      static permission: NotificationPermission = 'default';
      static requestPermission = vi.fn(async () => 'default' as NotificationPermission);
    },
  );
}

function withoutPushApis(): void {
  defineNavigator('serviceWorker', undefined);
  vi.stubGlobal('PushManager', undefined);
  vi.stubGlobal('Notification', undefined);
}

function detect(): PushEnvironment {
  return detectPushEnvironment();
}

afterEach(() => {
  for (const [name, descriptor] of originalDescriptors) {
    if (descriptor) {
      Object.defineProperty(navigator, name, descriptor);
    } else {
      delete (navigator as unknown as Record<string, unknown>)[name];
    }
  }
  originalDescriptors.clear();
  Reflect.deleteProperty(window, 'isSecureContext');
  vi.unstubAllGlobals();
});

describe('detectPushEnvironment', () => {
  it('reports ready on desktop Chrome with push support', () => {
    setUserAgent(WINDOWS_CHROME_UA);
    setSecureContext(true);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ready', platform: 'desktop' });
  });

  it('reports ready on Android Chrome', () => {
    setUserAgent(ANDROID_CHROME_UA);
    setSecureContext(true);
    defineNavigator('maxTouchPoints', 5);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ready', platform: 'android' });
  });

  it('reports unsupported when push APIs are missing', () => {
    setUserAgent(WINDOWS_CHROME_UA);
    setSecureContext(true);
    withoutPushApis();
    expect(detect()).toEqual({ kind: 'unsupported', platform: 'desktop' });
  });

  it('reports unsupported on Android without a PushManager', () => {
    setUserAgent(ANDROID_CHROME_UA);
    setSecureContext(true);
    defineNavigator('serviceWorker', {});
    vi.stubGlobal('Notification', class Notification {});
    vi.stubGlobal('PushManager', undefined);
    expect(detect()).toEqual({ kind: 'unsupported', platform: 'android' });
  });

  it('reports insecure when the page is not a secure context', () => {
    setUserAgent(WINDOWS_CHROME_UA);
    setSecureContext(false);
    withPushApis();
    expect(detect()).toEqual({ kind: 'insecure', platform: 'desktop' });
  });

  it('asks iPhone Safari users to install to the Home Screen when iOS is 16.4+', () => {
    setUserAgent(IPHONE_17_1);
    setSecureContext(true);
    setStandalone(false);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ios-install-required', platform: 'ios' });
  });

  it('treats iOS 16.4 on iPhone as install-required outside standalone mode', () => {
    setUserAgent(IPHONE_16_4);
    setSecureContext(true);
    setStandalone(false);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ios-install-required', platform: 'ios' });
  });

  it('reports ios-version-unsupported below iOS 16.4', () => {
    setUserAgent(IPHONE_16_3);
    setSecureContext(true);
    setStandalone(false);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ios-version-unsupported', platform: 'ios' });

    // Even when launched standalone, an older iOS cannot subscribe.
    setStandalone(true);
    expect(detect()).toEqual({ kind: 'ios-version-unsupported', platform: 'ios' });
  });

  it('reports ready for an installed iPhone app on iOS 16.4+ with push APIs', () => {
    setUserAgent(IPHONE_17_1);
    setSecureContext(true);
    setStandalone(true);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ready', platform: 'ios' });
  });

  it('accepts navigator.standalone as the standalone signal when matchMedia does not match', () => {
    setUserAgent(IPHONE_17_1);
    setSecureContext(true);
    setStandalone(false);
    defineNavigator('standalone', true);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ready', platform: 'ios' });
  });

  it('reports ios-version-unsupported for an installed iPad without push APIs', () => {
    setUserAgent(IPADOS_DESKTOP_UA);
    setSecureContext(true);
    defineNavigator('maxTouchPoints', 5);
    setStandalone(true);
    withoutPushApis();
    expect(detect()).toEqual({ kind: 'ios-version-unsupported', platform: 'ios' });
  });

  it('detects iPadOS desktop user agents as iOS via touch points', () => {
    setUserAgent(IPADOS_DESKTOP_UA);
    setSecureContext(true);
    defineNavigator('maxTouchPoints', 5);
    setStandalone(false);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ios-install-required', platform: 'ios' });
  });

  it('treats a real Mac (no touch points) as desktop', () => {
    setUserAgent(MAC_SAFARI_UA);
    setSecureContext(true);
    defineNavigator('maxTouchPoints', 0);
    withPushApis();
    expect(detect()).toEqual({ kind: 'ready', platform: 'desktop' });
  });
});

describe('urlBase64ToUint8Array', () => {
  it('decodes base64url without padding', () => {
    // Standard base64 for [1, 2, 3, 250, 251, 255] is "AQID+vv/" → base64url "AQID-vv_".
    expect(Array.from(urlBase64ToUint8Array('AQID-vv_'))).toEqual([1, 2, 3, 250, 251, 255]);
  });

  it('handles inputs whose length is already a multiple of 4 and tolerates surrounding whitespace', () => {
    expect(Array.from(urlBase64ToUint8Array('  AQID '))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3]);
  });

  it('decodes a 65-byte uncompressed P-256 public key', () => {
    const bytes = new Uint8Array(65);
    bytes[0] = 4;
    for (let index = 1; index < 65; index += 1) {
      bytes[index] = index;
    }
    const base64 = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    const decoded = urlBase64ToUint8Array(base64);
    expect(decoded).toHaveLength(65);
    expect(decoded[0]).toBe(4);
    expect(Array.from(decoded)).toEqual(Array.from(bytes));
  });

  it('throws on characters outside the base64 alphabet', () => {
    expect(() => urlBase64ToUint8Array('***')).toThrow();
  });
});

describe('push event constants', () => {
  it('exposes the agreed message and window event names', () => {
    expect(PUSH_SYNC_MESSAGE).toBe('daily-routine:push');
    expect(PUSH_EVENT).toBe('routine:push');
  });
});
