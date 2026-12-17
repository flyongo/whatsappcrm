'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import type { BroadcastApprovalDto } from '@/lib/broadcast-approval';

interface Props {
  broadcastId: string;
  onApproved?: () => void;
}

const statusMeta: Record<
  BroadcastApprovalDto['status'],
  { label: string; badgeClass: string }
> = {
  pending_external: {
    label: '1/2 Waiting for External Review',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  },
  pending_internal: {
    label: '2/2 Waiting for Team Approval',
    badgeClass: 'border-blue-500/30 bg-blue-500/10 text-blue-400',
  },
  approved: {
    label: 'Approved to Send',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  },
  rejected: {
    label: 'Changes Requested / Rejected',
    badgeClass: 'border-red-500/30 bg-red-500/10 text-red-400',
  },
};

export function BroadcastApprovalPanel({ broadcastId, onApproved }: Props) {
  const [approval, setApproval] = useState<BroadcastApprovalDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reviewUrl, setReviewUrl] = useState<string | null>(null);
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/broadcasts/${encodeURIComponent(broadcastId)}/approval`);
      const data = await res.json();
      if (res.ok && data.approval) {
        setApproval(data.approval as BroadcastApprovalDto);
      }
    } finally {
      setLoading(false);
    }
  }, [broadcastId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleGenerateLink() {
    setBusy(true);
    try {
      const res = await fetch(`/api/broadcasts/${encodeURIComponent(broadcastId)}/approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'link' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not generate review link');
        return;
      }
      setApproval(data.approval as BroadcastApprovalDto);
      if (data.token) {
        const url = `${window.location.origin}/review/broadcast#${encodeURIComponent(data.token)}`;
        setReviewUrl(url);
        await navigator.clipboard?.writeText(url).catch(() => {});
        toast.success('Public review link generated and copied to clipboard');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleInternalDecision(action: 'approve' | 'reject') {
    setBusy(true);
    try {
      const res = await fetch(`/api/broadcasts/${encodeURIComponent(broadcastId)}/approval`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, comment }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Could not submit decision');
        return;
      }
      setApproval(data.approval as BroadcastApprovalDto);
      setComment('');
      if (action === 'approve') {
        toast.success('Broadcast approved by team member');
        onApproved?.();
      } else {
        toast.info('Broadcast rejected; generate a new review link after edits.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Loading dual-approval status…
      </div>
    );
  }

  if (!approval) return null;

  const meta = statusMeta[approval.status];

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Mandatory Dual Approval
          </h3>
        </div>
        <Badge variant="outline" className={meta.badgeClass}>
          {meta.label}
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs space-y-1">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            {approval.externalAt ? (
              <CheckCircle2 className="size-3.5 text-emerald-400" />
            ) : (
              <Clock className="size-3.5 text-amber-400" />
            )}
            Step 1: External Public Review
          </div>
          {approval.externalName ? (
            <p className="text-muted-foreground">
              Reviewed by <span className="font-medium text-foreground">{approval.externalName}</span>
              {approval.externalComment ? ` — "${approval.externalComment}"` : ''}
            </p>
          ) : (
            <p className="text-muted-foreground">
              Share an expiring review link with an external reviewer before team sign-off.
            </p>
          )}
        </div>

        <div className="rounded-xl border border-border/70 bg-muted/30 p-3 text-xs space-y-1">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            {approval.status === 'approved' ? (
              <CheckCircle2 className="size-3.5 text-emerald-400" />
            ) : approval.status === 'rejected' ? (
              <XCircle className="size-3.5 text-red-400" />
            ) : (
              <Clock className="size-3.5 text-muted-foreground" />
            )}
            Step 2: Internal Team Member
          </div>
          {approval.internalAt ? (
            <p className="text-muted-foreground">
              {approval.status === 'approved' ? 'Approved' : 'Rejected'}
              {approval.internalComment ? ` — "${approval.internalComment}"` : ''}
            </p>
          ) : (
            <p className="text-muted-foreground">
              A different signed-in admin/owner must approve after external review.
            </p>
          )}
        </div>
      </div>

      {approval.canLink && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleGenerateLink}
            disabled={busy}
            className="gap-1.5"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}
            Generate Public Review Link
          </Button>
          {reviewUrl && (
            <div className="flex flex-1 min-w-[220px] items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs">
              <span className="truncate text-muted-foreground">{reviewUrl}</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 px-2"
                onClick={() => {
                  void navigator.clipboard?.writeText(reviewUrl);
                  toast.success('Copied review link');
                }}
              >
                <Copy className="size-3" />
              </Button>
              <a
                href={reviewUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary hover:underline"
                aria-label="Open public review link"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </div>
          )}
        </div>
      )}

      {approval.canApprove && (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Optional internal approval or rejection note…"
            rows={2}
            className="bg-background text-xs"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void handleInternalDecision('approve')}
              disabled={busy}
              className="gap-1.5"
            >
              <CheckCircle2 className="size-3.5" />
              Approve Broadcast
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => void handleInternalDecision('reject')}
              disabled={busy}
              className="gap-1.5"
            >
              <XCircle className="size-3.5" />
              Reject
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
