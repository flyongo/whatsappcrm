'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

interface PreviewPayload {
  name: string;
  templateName: string;
  language: string;
  body: string;
  recipientCount: number;
  scheduledAt: string | null;
  expiresAt: string;
  status: string;
}

export default function PublicBroadcastReviewPage() {
  const [token, setToken] = useState<string>('');
  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedStatus, setSubmittedStatus] = useState<string | null>(null);

  useEffect(() => {
    const rawHash = window.location.hash.replace(/^#/, '');
    const decoded = rawHash ? decodeURIComponent(rawHash) : '';
    setToken(decoded);
    if (!decoded) {
      setError('Missing review token in URL.');
      setLoading(false);
      return;
    }
    void (async () => {
      try {
        const res = await fetch('/api/broadcast-review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: decoded, action: 'preview' }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not load broadcast review.');
        } else {
          setPreview(data.preview as PreviewPayload);
        }
      } catch {
        setError('Network error while loading review.');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function submitDecision(action: 'approve' | 'reject') {
    if (!name.trim()) {
      setError('Please enter your name before submitting.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/broadcast-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action, name: name.trim(), comment: comment.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not submit decision.');
        return;
      }
      setSubmittedStatus(action === 'approve' ? 'approved' : 'rejected');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-dvh bg-background px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-xl space-y-6 rounded-2xl border border-border bg-card p-5 sm:p-7 shadow-sm">
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            External Broadcast Review
          </p>
          <h1 className="text-xl font-bold text-foreground">
            {preview ? preview.name : 'Campaign Approval'}
          </h1>
          <p className="text-xs text-muted-foreground">
            Review the message content and audience count below. Approving sends it to internal team sign-off—no messages are sent from this page.
          </p>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading campaign preview…
          </div>
        ) : submittedStatus ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-300 flex items-center gap-2.5">
            <CheckCircle2 className="size-5 shrink-0" />
            <span>
              {submittedStatus === 'approved'
                ? 'Thank you! Your approval was recorded and forwarded to an internal team member.'
                : 'Your feedback was recorded and the broadcast was marked as rejected.'}
            </span>
          </div>
        ) : error && !preview ? (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300 flex items-center gap-2.5">
            <ShieldAlert className="size-5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : preview ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-muted-foreground">Template</p>
                <p className="mt-0.5 font-medium text-foreground">{preview.templateName}</p>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <p className="text-muted-foreground">Recipients</p>
                <p className="mt-0.5 font-medium text-foreground">{preview.recipientCount}</p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background p-4 space-y-1.5">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Message Copy ({preview.language})
              </p>
              <p className="whitespace-pre-wrap text-sm text-foreground">
                {preview.body || 'No message body preview available.'}
              </p>
            </div>

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              <span>Link expires {new Date(preview.expiresAt).toLocaleString()}</span>
            </div>

            {error && (
              <p className="text-xs text-red-400">{error}</p>
            )}

            {preview.status === 'pending_external' ? (
              <div className="space-y-3 border-t border-border pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor="reviewer-name">Your Name</Label>
                  <Input
                    id="reviewer-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Priya Sharma"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="reviewer-comment">Notes (optional)</Label>
                  <Textarea
                    id="reviewer-comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder="Add approval notes or requested changes…"
                    rows={2}
                  />
                </div>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() => void submitDecision('reject')}
                    disabled={submitting}
                    className="gap-1.5"
                  >
                    <XCircle className="size-4" />
                    Request Changes
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void submitDecision('approve')}
                    disabled={submitting}
                    className="gap-1.5"
                  >
                    {submitting ? <Loader2 className="size-4 animate-spin" /> : <CheckCircle2 className="size-4" />}
                    Approve for Team Sign-off
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
                This review link has already been completed ({preview.status.replace('_', ' ')}).
              </div>
            )}
          </div>
        ) : null}
      </div>
    </main>
  );
}
