"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[GlobalError]", error);
  }, [error]);

  return (
    <html lang="en" data-theme="flyongo" data-mode="dark">
      <body className="flex min-h-dvh items-center justify-center bg-[#151126] p-6 text-[#fbf8f3] font-sans">
        <div className="w-full max-w-md rounded-2xl border border-[#332a5c] bg-[#1c1634] p-6 text-center shadow-xl">
          <h1 className="text-lg font-semibold">This page couldn&apos;t load</h1>
          <p className="mt-2 text-xs text-[#aca4cb] break-words">
            {error?.message || "A client or server error occurred while loading this page."}
          </p>
          {error?.digest && (
            <p className="mt-1 font-mono text-[10px] text-[#aca4cb]">
              Digest: {error.digest}
            </p>
          )}
          <div className="mt-5 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => reset()}
              className="rounded-lg bg-[#5e47ff] px-4 py-2 text-xs font-medium text-white hover:bg-[#4931eb]"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg border border-[#332a5c] bg-[#261f45] px-4 py-2 text-xs font-medium text-[#fbf8f3] hover:bg-[#2c2450]"
            >
              Reload
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
