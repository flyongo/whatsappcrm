"use client";

import { useCallback, useEffect, useState } from "react";
import {
  isProxiedMediaUrl,
  loadMediaBlob,
  MediaResponseError,
} from "@/lib/media/blob-cache";

export type MediaLoadStatus = "idle" | "loading" | "ready" | "error";

interface MediaBlobUrlState {
  /** Ready-to-render URL: the original for public media, an object URL for proxied. */
  src: string | null;
  status: MediaLoadStatus;
  errorStatus: number | null;
  errorDetail: string | null;
  retry: () => void;
}

/** A settled load, tagged with the URL it belongs to. */
interface ResolvedMedia {
  url: string;
  objectUrl: string | null;
  failed: boolean;
  errorStatus: number | null;
  errorDetail: string | null;
}

export function useMediaBlobUrl(url: string | undefined): MediaBlobUrlState {
  const [resolved, setResolved] = useState<ResolvedMedia | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);

  useEffect(() => {
    if (!url || !isProxiedMediaUrl(url)) return;

    let cancelled = false;
    let objectUrl: string | null = null;

    loadMediaBlob(url)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolved({
          url,
          objectUrl,
          failed: false,
          errorStatus: null,
          errorDetail: null,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        const status = err instanceof MediaResponseError ? err.status : null;
        const detail =
          err instanceof MediaResponseError
            ? err.detail ?? err.message
            : err instanceof Error
              ? err.message
              : null;
        setResolved({
          url,
          objectUrl: null,
          failed: true,
          errorStatus: status,
          errorDetail: detail,
        });
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, attempt]);

  if (!url) {
    return { src: null, status: "idle", errorStatus: null, errorDetail: null, retry };
  }

  // Nothing to load for a public URL — derived here rather than pushed
  // through state so the first paint already has the image.
  if (!isProxiedMediaUrl(url)) {
    return { src: url, status: "ready", errorStatus: null, errorDetail: null, retry };
  }

  // A result for a *previous* URL is stale; the new URL's load is already
  // in flight, so report loading rather than flashing the old image.
  if (resolved?.url === url) {
    return resolved.failed
      ? {
          src: null,
          status: "error",
          errorStatus: resolved.errorStatus,
          errorDetail: resolved.errorDetail,
          retry,
        }
      : {
          src: resolved.objectUrl,
          status: "ready",
          errorStatus: null,
          errorDetail: null,
          retry,
        };
  }

  return { src: null, status: "loading", errorStatus: null, errorDetail: null, retry };
}
