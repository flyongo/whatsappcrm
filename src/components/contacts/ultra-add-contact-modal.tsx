'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  FileText,
  Loader2,
  QrCode,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { dedupeByPhone, normalizeKey } from '@/lib/contacts/dedupe';
import {
  parseVcfContacts,
  parseWhatsAppGroupOrBulkText,
  type SmartParseResult,
} from '@/lib/contacts/parse-smart-contacts';
import {
  assignImportedContactTags,
  resolveImportTagIds,
} from '@/lib/contacts/resolve-import-tags';
import type { ContactList } from '@/types';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

type UltraTab = 'vcf' | 'group' | 'qr';

interface UltraAddContactModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => void;
}

export function UltraAddContactModal({
  open,
  onOpenChange,
  onImported,
}: UltraAddContactModalProps) {
  const supabase = createClient();
  const { accountId } = useAuth();

  const [tab, setTab] = useState<UltraTab>('group');
  const [rawText, setRawText] = useState('');
  const [defaultTag, setDefaultTag] = useState('');
  const [lists, setLists] = useState<ContactList[]>([]);
  const [targetListId, setTargetListId] = useState('');
  const [newListName, setNewListName] = useState('');
  const [parsed, setParsed] = useState<SmartParseResult | null>(null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (!open) return;
    fetch('/api/contacts/lists', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setLists(j.lists ?? []))
      .catch(() => {});
  }, [open]);

  const handleFile = async (file: File) => {
    const text = await file.text();
    setRawText(text);
    const res =
      file.name.toLowerCase().endsWith('.vcf') || /BEGIN:VCARD/i.test(text)
        ? parseVcfContacts(text)
        : parseWhatsAppGroupOrBulkText(text, defaultTag.trim() || undefined);
    setParsed(res);
    if (res.rows.length === 0) {
      toast.error('No valid phone numbers found in this file.');
    } else {
      toast.success(`Parsed ${res.rows.length} unique contacts`);
    }
  };

  const handleParseText = () => {
    if (!rawText.trim()) {
      toast.error('Paste phone numbers, group export text, or upload a file.');
      return;
    }
    const res = parseWhatsAppGroupOrBulkText(
      rawText,
      defaultTag.trim() || undefined,
    );
    setParsed(res);
    if (res.rows.length === 0) {
      toast.error('No valid phone numbers found.');
    }
  };

  const handleImport = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    if (!accountId) {
      toast.error('Workspace account not ready.');
      return;
    }
    setImporting(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error('Not authenticated');

      const { data: existingRows } = await supabase
        .from('contacts')
        .select('id, phone')
        .eq('account_id', accountId);

      const existingKeys = new Set(
        (existingRows ?? []).map((r) => normalizeKey(r.phone)),
      );
      const { unique } = dedupeByPhone(parsed.rows);
      const uniqueRows = unique.filter(
        (r) => !existingKeys.has(normalizeKey(r.phone)),
      );
      const existingDupes = unique.length - uniqueRows.length;

      let insertedIds: string[] = [];
      if (uniqueRows.length > 0) {
        const insertPayload = uniqueRows.map((r) => ({
          user_id: user.id,
          account_id: accountId,
          name: r.name || r.phone,
          phone: r.phone,
          email: r.email || null,
          company: r.company || null,
        }));

        const { data: inserted, error } = await supabase
          .from('contacts')
          .insert(insertPayload)
          .select('id, phone');
        if (error) throw error;
        insertedIds = (inserted ?? []).map((c) => c.id);

        // Assign tags if any
        const allTagNames = new Set<string>();
        for (const r of uniqueRows) {
          for (const tg of r.tagNames) allTagNames.add(tg);
        }
        if (defaultTag.trim()) allTagNames.add(defaultTag.trim());

        if (allTagNames.size > 0 && inserted && inserted.length > 0) {
          const { tagIdByKey } = await resolveImportTagIds(supabase, {
            accountId,
            userId: user.id,
            tagNames: [...allTagNames],
            canCreateTags: true,
          });
          const idByPhone = new Map(inserted.map((c) => [c.phone, c.id]));
          const assignments = uniqueRows
            .map((r) => ({
              contactId: idByPhone.get(r.phone) ?? '',
              tagNames: defaultTag.trim()
                ? [...new Set([...r.tagNames, defaultTag.trim()])]
                : r.tagNames,
            }))
            .filter((a) => Boolean(a.contactId) && a.tagNames.length > 0);
          if (assignments.length > 0) {
            await assignImportedContactTags(
              supabase,
              assignments,
              tagIdByKey,
            );
          }
        }
      }

      // Also include existing matched contacts if assigning to a Contact List
      const allTargetIds = new Set<string>(insertedIds);
      if (existingRows && parsed.rows.length > 0) {
        const wantedPhones = new Set(parsed.rows.map((r) => r.phone));
        for (const ex of existingRows) {
          if (wantedPhones.has(ex.phone)) allTargetIds.add(ex.id);
        }
      }

      const targetIds = [...allTargetIds];
      if (targetIds.length > 0) {
        if (targetListId === '__new__' && newListName.trim()) {
          await fetch('/api/contacts/lists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: newListName.trim(),
              contactIds: targetIds,
            }),
          });
        } else if (targetListId && targetListId !== '__new__') {
          await fetch('/api/contacts/lists', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              listId: targetListId,
              contactIds: targetIds,
            }),
          });
        }
      }

      toast.success(
        `Imported ${insertedIds.length} new contacts (${existingDupes} already existed)${
          targetListId ? ' & added to Contact List' : ''
        }`,
      );
      setParsed(null);
      setRawText('');
      onOpenChange(false);
      onImported();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const mobileCompanionUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/contacts`
      : 'https://whatsappcrm-orpin.vercel.app/contacts';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </span>
            Ultra-Advanced Contact &amp; Group Sync
          </DialogTitle>
          <DialogDescription>
            Import phone contacts (.vcf), extract WhatsApp Group numbers (.txt /
            paste), and assign directly into any Contact List.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
          <Button
            type="button"
            size="sm"
            variant={tab === 'group' ? 'default' : 'outline'}
            onClick={() => setTab('group')}
          >
            <Users className="mr-1.5 h-3.5 w-3.5" />
            WhatsApp Group / Smart Paste
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'vcf' ? 'default' : 'outline'}
            onClick={() => setTab('vcf')}
          >
            <Smartphone className="mr-1.5 h-3.5 w-3.5" />
            Phone / vCard (.vcf) Sync
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'qr' ? 'default' : 'outline'}
            onClick={() => setTab('qr')}
          >
            <QrCode className="mr-1.5 h-3.5 w-3.5" />
            QR Mobile Companion
          </Button>
        </div>

        {tab === 'qr' ? (
          <div className="space-y-4 py-2">
            <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-border bg-muted/30 p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(mobileCompanionUrl)}`}
                alt="Mobile Contacts Sync QR"
                className="h-36 w-36 rounded-lg border border-border bg-white p-1.5 shrink-0"
              />
              <div className="space-y-2 text-xs text-muted-foreground">
                <p className="text-sm font-semibold text-foreground">
                  Scan with Phone to Upload Contacts / Group Export
                </p>
                <p>
                  1. Scan this QR code on your phone camera to open Flyongo
                  Contacts on mobile.
                </p>
                <p>
                  2. Export your phone contacts as <code>.vcf</code> (Google
                  Contacts / iCloud) or export any WhatsApp Group chat as{' '}
                  <code>.txt</code> and upload it directly.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Meta WhatsApp Cloud API Policy Note
                </p>
                <p>
                  Meta&apos;s official WhatsApp Business API does not support
                  scanning a personal WhatsApp Web QR code to scrape private
                  phone contacts or group member lists. Using unofficial QR
                  scrapers risks banning your WhatsApp number — use{' '}
                  <strong>vCard (.vcf)</strong> or{' '}
                  <strong>WhatsApp Group Export (.txt)</strong> above for 100%
                  safe, ban-free syncing.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-center space-y-2">
              <Upload className="mx-auto h-6 w-6 text-primary" />
              <p className="text-xs font-medium text-foreground">
                {tab === 'vcf'
                  ? 'Upload Android / iPhone / Google Contacts (.vcf)'
                  : 'Upload WhatsApp Group Chat Export (.txt) or paste numbers below'}
              </p>
              <input
                type="file"
                accept={tab === 'vcf' ? '.vcf,text/vcard' : '.txt,.vcf,.csv'}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                }}
                className="mx-auto block text-xs text-muted-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-primary-foreground"
              />
            </div>

            {tab === 'group' && (
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={
                    'Paste WhatsApp Group Export (.txt) OR lines like:\nRahul Sharma, +91 98765 43210\n+91 98111 22233'
                  }
                  className="w-full rounded-md border border-border bg-background p-2.5 text-xs font-mono"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleParseText}
                  >
                    <FileText className="mr-1.5 h-3.5 w-3.5" />
                    Extract Numbers &amp; Preview
                  </Button>
                </div>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Assign to Contact List
                </label>
                <select
                  value={targetListId}
                  onChange={(e) => setTargetListId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-muted px-2.5 text-xs text-foreground"
                >
                  <option value="">Contacts Directory Only</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.member_count ?? 0})
                    </option>
                  ))}
                  <option value="__new__">+ Create New Contact List...</option>
                </select>
                {targetListId === '__new__' && (
                  <Input
                    value={newListName}
                    onChange={(e) => setNewListName(e.target.value)}
                    placeholder="e.g. Dubai Group Leads"
                    className="mt-2 h-8 text-xs"
                  />
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Auto-Tag Imported Contacts (optional)
                </label>
                <Input
                  value={defaultTag}
                  onChange={(e) => setDefaultTag(e.target.value)}
                  placeholder="e.g. WA-Group-Dubai"
                  className="h-9 text-xs"
                />
              </div>
            </div>

            {parsed && (
              <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-foreground">
                    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    Ready: {parsed.rows.length} unique contacts
                  </span>
                  <div className="flex gap-1.5">
                    <Badge variant="outline" className="text-[10px]">
                      Format: {parsed.format}
                    </Badge>
                    {parsed.duplicateCount > 0 && (
                      <Badge variant="secondary" className="text-[10px]">
                        {parsed.duplicateCount} dupes skipped
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="max-h-36 overflow-y-auto divide-y divide-border/60 rounded border border-border bg-background text-xs">
                  {parsed.rows.slice(0, 25).map((r, i) => (
                    <div
                      key={`${r.phone}-${i}`}
                      className="flex items-center justify-between px-2.5 py-1.5"
                    >
                      <span className="font-medium text-foreground truncate max-w-[45%]">
                        {r.name}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        {r.phone}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          {tab !== 'qr' && (
            <Button
              type="button"
              disabled={importing || !parsed || parsed.rows.length === 0}
              onClick={() => void handleImport()}
            >
              {importing && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Import {parsed?.rows.length ? `${parsed.rows.length} ` : ''}Contacts
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
