'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Filter, Layers, ListPlus, Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ContactList, ContactSegment } from '@/types';

export function SegmentsAndListsPanel({
  selectedContactIds,
}: {
  selectedContactIds: string[];
}) {
  const [segments, setSegments] = useState<ContactSegment[]>([]);
  const [lists, setLists] = useState<ContactList[]>([]);
  const [loading, setLoading] = useState(true);

  const [segName, setSegName] = useState('');
  const [segStage, setSegStage] = useState('');
  const [segCtwaOnly, setSegCtwaOnly] = useState(false);

  const [listName, setListName] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, lRes] = await Promise.all([
        fetch('/api/contacts/segments', { cache: 'no-store' }),
        fetch('/api/contacts/lists', { cache: 'no-store' }),
      ]);
      const sJson = await sRes.json().catch(() => ({}));
      const lJson = await lRes.json().catch(() => ({}));
      if (sRes.ok) setSegments(sJson.segments ?? []);
      if (lRes.ok) setLists(lJson.lists ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function createSegment() {
    if (!segName.trim()) return;
    const res = await fetch('/api/contacts/segments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: segName.trim(),
        filter_config: {
          ...(segStage ? { lead_stage: segStage } : {}),
          ...(segCtwaOnly ? { ctwa_only: true } : {}),
          opted_in_only: true,
        },
      }),
    });
    if (res.ok) {
      toast.success('Segment saved');
      setSegName('');
      await loadAll();
    } else {
      toast.error('Failed to save segment');
    }
  }

  async function deleteSegment(id: string) {
    await fetch(`/api/contacts/segments?id=${id}`, { method: 'DELETE' });
    await loadAll();
  }

  async function createList() {
    if (!listName.trim()) return;
    const res = await fetch('/api/contacts/lists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: listName.trim(),
        contactIds: selectedContactIds,
      }),
    });
    if (res.ok) {
      toast.success(
        selectedContactIds.length > 0
          ? `List created with ${selectedContactIds.length} selected contact(s)`
          : 'List created',
      );
      setListName('');
      await loadAll();
    } else {
      toast.error('Failed to create list');
    }
  }

  async function deleteList(id: string) {
    await fetch(`/api/contacts/lists?id=${id}`, { method: 'DELETE' });
    await loadAll();
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading segments &amp; lists...
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Dynamic Segments */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Filter className="size-4 text-primary" />
            Smart Audience Segments
          </CardTitle>
          <CardDescription>
            Dynamic filter cohorts reusable in Broadcasts &amp; AI Campaign Agent.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Input
              value={segName}
              onChange={(e) => setSegName(e.target.value)}
              placeholder="Segment name (e.g. Hot Ad Leads)"
              className="flex-1 min-w-[160px]"
            />
            <select
              className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
              value={segStage}
              onChange={(e) => setSegStage(e.target.value)}
            >
              <option value="">Any Lead Stage</option>
              <option value="hot">Hot</option>
              <option value="qualifying">Qualifying</option>
              <option value="qualified">Qualified</option>
              <option value="converted">Converted</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={segCtwaOnly}
                onChange={(e) => setSegCtwaOnly(e.target.checked)}
              />
              CTWA Ads Only
            </label>
            <Button size="sm" onClick={() => void createSegment()} disabled={!segName.trim()}>
              <Plus className="mr-1 size-3.5" /> Save Segment
            </Button>
          </div>

          <div className="space-y-2">
            {segments.length === 0 ? (
              <p className="text-xs text-muted-foreground">No saved segments yet.</p>
            ) : (
              segments.map((seg) => (
                <div
                  key={seg.id}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <div>
                    <p className="font-medium text-foreground">{seg.name}</p>
                    <div className="mt-1 flex gap-1.5">
                      {seg.filter_config?.lead_stage && (
                        <Badge variant="secondary" className="text-[10px]">
                          Stage: {seg.filter_config.lead_stage}
                        </Badge>
                      )}
                      {seg.filter_config?.ctwa_only && (
                        <Badge variant="outline" className="text-[10px]">
                          Meta CTWA Lead
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => void deleteSegment(seg.id)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>

      {/* Static Lists */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Layers className="size-4 text-primary" />
            Contact Lists
          </CardTitle>
          <CardDescription>
            Curated static lists for targeted launches ({selectedContactIds.length} currently selected in table).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Input
              value={listName}
              onChange={(e) => setListName(e.target.value)}
              placeholder="New list name (e.g. Dubai Expo 2026)"
              className="flex-1"
            />
            <Button size="sm" onClick={() => void createList()} disabled={!listName.trim()}>
              <ListPlus className="mr-1 size-3.5" /> Create List
            </Button>
          </div>

          <div className="space-y-2">
            {lists.length === 0 ? (
              <p className="text-xs text-muted-foreground">No contact lists created yet.</p>
            ) : (
              lists.map((lst) => (
                <div
                  key={lst.id}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <div>
                    <p className="font-medium text-foreground">{lst.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {lst.member_count ?? 0} contact(s)
                    </p>
                  </div>
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    onClick={() => void deleteList(lst.id)}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
