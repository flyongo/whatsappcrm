'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface SyncedLeadBatchSummary {
  id: string;
  source: string;
  page_url?: string | null;
  query_label?: string | null;
  leads: Array<{
    name: string;
    phone: string;
    email?: string;
    company?: string;
  }>;
  created_at: string;
}

interface LeadSyncExtensionCardProps {
  syncToken: string | null;
  syncChecking: boolean;
  queueReady: boolean | null;
  syncedBatches: SyncedLeadBatchSummary[];
  onCheckSynced: () => void;
  onLoadBatch: (batch: SyncedLeadBatchSummary) => void;
}

export function LeadSyncExtensionCard({
  syncToken,
  syncChecking,
  queueReady,
  syncedBatches,
  onCheckSynced,
  onLoadBatch,
}: LeadSyncExtensionCardProps) {
  const [showSetup, setShowSetup] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);

  async function handleCopyToken() {
    if (!syncToken) return;
    try {
      await navigator.clipboard.writeText(syncToken);
      setCopyFallback(false);
      toast.success('Sync Token copied. Paste it into the Chrome Extension.');
    } catch {
      setCopyFallback(true);
      toast.error('Clipboard access blocked. Copy the token manually below.');
    }
  }

  return (
    <div className="rounded-lg border border-primary/25 bg-primary/5 p-3 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-semibold text-foreground">
              Chrome Extension Live Sync
            </p>
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                queueReady === false
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  : syncedBatches.length > 0
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-background text-muted-foreground'
              }`}
            >
              {queueReady === false
                ? 'Queue Unavailable'
                : syncedBatches.length > 0
                  ? `${syncedBatches.length} ready`
                  : 'Waiting for push'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Pair the CRM Lead Sync Chrome extension once with your Sync Token, then push leads directly from LinkedIn or Google Maps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {syncToken && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => void handleCopyToken()}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Copy Sync Token
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 text-xs"
            disabled={syncChecking}
            onClick={onCheckSynced}
          >
            {syncChecking ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            )}
            Check Synced ({syncedBatches.length})
          </Button>
        </div>
      </div>

      {queueReady === false && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            Live Sync queue is not available yet on this workspace database. Apply the lead-sync migration or use Smart Free / Group Paste instead.
          </span>
        </div>
      )}

      {copyFallback && syncToken && (
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground">
            Manual copy token
          </label>
          <input
            type="text"
            readOnly
            value={syncToken}
            onFocus={(e) => e.currentTarget.select()}
            className="h-8 w-full rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
          />
        </div>
      )}

      <button
        type="button"
        onClick={() => setShowSetup((v) => !v)}
        aria-expanded={showSetup}
        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
      >
        {showSetup ? (
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {showSetup ? 'Hide setup instructions' : 'How to install & pair'}
      </button>

      {showSetup && (
        <ol className="list-decimal list-inside space-y-1 rounded-md border border-border bg-background/70 p-2.5 text-xs text-muted-foreground">
          <li>Open Chrome Extensions (<code className="text-foreground">chrome://extensions</code>) and enable Developer Mode.</li>
          <li>Click <strong>Load unpacked</strong> and select the Lead Sync extension folder provided by your CRM admin.</li>
          <li>Open the extension, paste your CRM URL and <strong>Sync Token</strong>, then click <strong>Push Directly to CRM</strong> on any LinkedIn or Google Maps page.</li>
        </ol>
      )}

      {syncedBatches.length > 0 && (
        <div className="space-y-1.5 pt-1">
          {syncedBatches.map((batch) => (
            <div
              key={batch.id}
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs"
            >
              <span className="truncate font-medium text-foreground">
                {batch.query_label || batch.source} · {batch.leads.length} leads
              </span>
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs"
                onClick={() => onLoadBatch(batch)}
              >
                Load into CRM →
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
