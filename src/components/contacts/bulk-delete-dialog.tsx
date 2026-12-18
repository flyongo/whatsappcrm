'use client';

import { useEffect, useState } from 'react';
import { Calendar, Loader2, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { Tag as TagType } from '@/types';

interface BulkDeleteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tags: TagType[];
  onDeleted: () => void;
}

export function BulkDeleteDialog({
  open,
  onOpenChange,
  tags,
  onDeleted,
}: BulkDeleteDialogProps) {
  const [mode, setMode] = useState<'by_date' | 'by_tag'>('by_date');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tagId, setTagId] = useState('');
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (mode === 'by_tag' && !tagId && tags.length > 0) {
      setTagId(tags[0].id);
    }
  }, [open, mode, tagId, tags]);

  useEffect(() => {
    if (!open) return;
    if (mode === 'by_date' && !date) return;
    if (mode === 'by_tag' && !tagId) {
      setPreviewCount(0);
      return;
    }

    let cancelled = false;
    setLoadingPreview(true);
    fetch('/api/contacts/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        date: mode === 'by_date' ? date : undefined,
        tagId: mode === 'by_tag' ? tagId : undefined,
        preview: true,
      }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setPreviewCount(typeof d.count === 'number' ? d.count : 0);
      })
      .catch(() => {
        if (!cancelled) setPreviewCount(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode, date, tagId]);

  async function handleDelete() {
    if (!previewCount) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/contacts/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          date: mode === 'by_date' ? date : undefined,
          tagId: mode === 'by_tag' ? tagId : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Failed to delete contacts');
        return;
      }
      toast.success(`Deleted ${data.deletedCount ?? previewCount} contacts`);
      onOpenChange(false);
      onDeleted();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md sm:rounded-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trash2 className="size-4 text-destructive" />
            Bulk Delete Contacts
          </DialogTitle>
          <DialogDescription>
            Delete contacts added on a specific date or belonging to an import group/tag in one click.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setMode('by_date')}
            className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              mode === 'by_date'
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-background text-muted-foreground hover:bg-muted'
            }`}
          >
            <Calendar className="size-3.5" />
            By Date Added
          </button>
          <button
            type="button"
            onClick={() => setMode('by_tag')}
            className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              mode === 'by_tag'
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-background text-muted-foreground hover:bg-muted'
            }`}
          >
            <Tag className="size-3.5" />
            By Group / Tag
          </button>
        </div>

        {mode === 'by_date' ? (
          <div className="space-y-1.5">
            <Label>Date Added (UTC)</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label>Import Group / Tag</Label>
            <select
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs"
              value={tagId}
              onChange={(e) => setTagId(e.target.value)}
            >
              {tags.length === 0 ? (
                <option value="">No groups/tags available</option>
              ) : (
                tags.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))
              )}
            </select>
          </div>
        )}

        <div className="rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5 text-xs">
          {loadingPreview ? (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Counting matching contacts...
            </span>
          ) : (
            <span className="text-foreground">
              <strong>{previewCount ?? 0}</strong> contact{previewCount === 1 ? '' : 's'} will be permanently deleted.
            </span>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={deleting || loadingPreview || !previewCount}
            onClick={() => void handleDelete()}
          >
            {deleting && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            Delete {previewCount ?? 0} Contacts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
