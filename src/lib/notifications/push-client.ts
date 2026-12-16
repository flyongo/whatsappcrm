'use client';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeDeviceToWebPush(
  soundEnabled: boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { ok: false, error: 'PushManager not supported on this browser' };
  }

  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    const reg = await navigator.serviceWorker.ready;
    if (!reg.pushManager) {
      return { ok: false, error: 'PushManager unavailable' };
    }

    const keyRes = await fetch('/api/notifications/push-subscribe');
    if (!keyRes.ok) {
      return { ok: false, error: 'Could not load VAPID public key' };
    }
    const { publicKey } = (await keyRes.json()) as { publicKey?: string };
    if (!publicKey) {
      return { ok: false, error: 'Missing VAPID public key' };
    }

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const json = sub.toJSON();
    const saveRes = await fetch('/api/notifications/push-subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint: sub.endpoint,
        keys: json.keys,
        soundEnabled,
        userAgent: window.navigator.userAgent,
      }),
    });

    if (!saveRes.ok) {
      return { ok: false, error: 'Failed to save push subscription' };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Push subscription failed',
    };
  }
}

export async function syncWebPushSoundPref(soundEnabled: boolean): Promise<void> {
  try {
    await fetch('/api/notifications/push-subscribe', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ soundEnabled }),
    });
  } catch {
    // Non-fatal
  }
}

export async function unsubscribeDeviceFromWebPush(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => undefined);
        await fetch('/api/notifications/push-subscribe', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint }),
        });
        return;
      }
    }
    await fetch('/api/notifications/push-subscribe', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
  } catch {
    // Non-fatal
  }
}
