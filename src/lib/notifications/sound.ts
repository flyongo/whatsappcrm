'use client';

const SOUND_PREF_KEY = 'wacrm.notifySound';

export function isNotifySoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setNotifySoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

/**
 * Crisp two-tone WhatsApp-style incoming message chime using Web Audio API
 * (zero external MP3 dependency, works offline in installed PWAs).
 */
export function playMessageChime(): void {
  if (!isNotifySoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration);
    };

    playTone(880, 0, 0.14);
    playTone(1174.66, 0.11, 0.18);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    void ctx.close().catch(() => {});
  }
}

let activeRingInterval: number | null = null;

/**
 * Starts a repeating dual-tone ringtone for incoming WhatsApp calls.
 */
export function startCallRingtone(): void {
  if (!isNotifySoundEnabled() || typeof window === 'undefined') return;
  stopCallRingtone();

  const ringOnce = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      for (const offset of [0, 0.25]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(659.25, now + offset);
        gain.gain.setValueAtTime(0.001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.16, now + offset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.22);
      }
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 800);
    } catch {
      void ctx.close().catch(() => {});
    }
  };

  ringOnce();
  activeRingInterval = window.setInterval(ringOnce, 2200);
}

export function stopCallRingtone(): void {
  if (typeof window === 'undefined') return;
  if (activeRingInterval !== null) {
    window.clearInterval(activeRingInterval);
    activeRingInterval = null;
  }
}
