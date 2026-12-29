import { apiFetch } from '../../lib/api';
import type { PushConfig, PushStatus, PushTestResult } from '../../types/api';

export interface PushSubscriptionResponse {
  data: {
    id: number;
    subscribed_at: string;
  };
}

export function getPushConfig(): Promise<PushConfig> {
  return apiFetch<PushConfig>('/push/config', { token: null, skipAuthHandler: true });
}

export async function registerSubscription(json: PushSubscriptionJSON): Promise<PushSubscriptionResponse> {
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) {
    throw new Error('This browser returned an incomplete push subscription.');
  }
  return apiFetch<PushSubscriptionResponse>('/push/subscriptions', {
    method: 'POST',
    body: {
      endpoint: json.endpoint,
      keys: { p256dh, auth },
    },
  });
}

export function deleteSubscription(endpoint: string): Promise<void> {
  return apiFetch<void>('/push/subscriptions', {
    method: 'DELETE',
    body: { endpoint },
  });
}

export function getPushStatus(endpoint?: string): Promise<PushStatus> {
  const query = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : '';
  return apiFetch<PushStatus>(`/push/status${query}`);
}

export function sendTestPush(): Promise<PushTestResult> {
  return apiFetch<PushTestResult>('/push/test', { method: 'POST' });
}
