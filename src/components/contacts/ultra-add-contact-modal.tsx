'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  QrCode,
  RefreshCw,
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
import { parseContactPhoneInput } from '@/lib/whatsapp/phone-utils';
import { fetchGoogleContactsViaOAuth } from './google-contacts-sync';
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

type UltraTab = 'wa_qr' | 'google' | 'group' | 'vcf';

interface WaBridgeGroup {
  id: string;
  subject: string;
  size: number;
  participants: Array<{ phone: string; name: string; isAdmin: boolean }>;
}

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

  const [tab, setTab] = useState<UltraTab>('wa_qr');
  const [rawText, setRawText] = useState('');
  const [defaultTag, setDefaultTag] = useState('');
  const [lists, setLists] = useState<ContactList[]>([]);
  const [targetListId, setTargetListId] = useState('');
  const [newListName, setNewListName] = useState('');
  const [parsed, setParsed] = useState<SmartParseResult | null>(null);
  const [importing, setImporting] = useState(false);

  // WhatsApp Linked-Devices QR Bridge state
  const [bridgeUrl, setBridgeUrl] = useState('http://localhost:3101');
  const [bridgeSecret, setBridgeSecret] = useState('');
  const [bridgeStatus, setBridgeStatus] = useState<
    'disconnected' | 'connecting' | 'qr_ready' | 'connected'
  >('disconnected');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [bridgeMe, setBridgeMe] = useState<{ id?: string; name?: string } | null>(
    null,
  );
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeGroups, setBridgeGroups] = useState<WaBridgeGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);

  // Google Contacts OAuth state
  const [googleClientId, setGoogleClientId] = useState(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '',
  );
  const [googleSyncing, setGoogleSyncing] = useState(false);

  useEffect(() => {
    if (!open) return;
    const savedUrl =
      typeof window !== 'undefined'
        ? window.localStorage.getItem('flyongo_wa_bridge_url')
        : null;
    if (savedUrl) setBridgeUrl(savedUrl);

    fetch('/api/contacts/lists', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setLists(j.lists ?? []))
      .catch(() => {});
  }, [open]);

  const callBridge = useCallback(
    async (
      action: 'health' | 'connect' | 'qr' | 'contacts' | 'groups' | 'logout',
    ) => {
      const cleanUrl = bridgeUrl.trim().replace(/\/$/, '');
      if (typeof window !== 'undefined' && cleanUrl) {
        window.localStorage.setItem('flyongo_wa_bridge_url', cleanUrl);
      }
      const isLocal =
        cleanUrl.startsWith('http://localhost') ||
        cleanUrl.startsWith('http://127.0.0.1');

      if (isLocal) {
        const method =
          action === 'connect' || action === 'logout' ? 'POST' : 'GET';
        const res = await fetch(`${cleanUrl}/${action}`, {
          method,
          headers: bridgeSecret.trim()
            ? { 'x-bridge-secret': bridgeSecret.trim() }
            : undefined,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Bridge error (${res.status})`);
        return json;
      }

      const res = await fetch('/api/contacts/wa-bridge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bridge_url: cleanUrl,
          secret: bridgeSecret.trim() || undefined,
          action,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Bridge error (${res.status})`);
      return json;
    },
    [bridgeUrl, bridgeSecret],
  );

  // Poll QR / connection status while waiting for scan
  useEffect(() => {
    if (!open || tab !== 'wa_qr') return;
    if (bridgeStatus !== 'connecting' && bridgeStatus !== 'qr_ready') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await callBridge('qr');
        if (res.status) setBridgeStatus(res.status);
        setQrDataUrl(res.qrDataUrl ?? null);
        setBridgeMe(res.me ?? null);
      } catch {
        // ignore transient poll failures
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [open, tab, bridgeStatus, callBridge]);

  const handleGenerateWaQr = async () => {
    setBridgeBusy(true);
    try {
      const res = await callBridge('connect');
      setBridgeStatus(res.status || 'connecting');
      setQrDataUrl(res.qrDataUrl ?? null);
      setBridgeMe(res.me ?? null);
      toast.success('WhatsApp Bridge started — scan QR with WhatsApp → Linked Devices');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not reach WhatsApp Bridge. Start scripts/wa-bridge first.',
      );
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleFetchWaContacts = async () => {
    setBridgeBusy(true);
    try {
      const res = (await callBridge('contacts')) as {
        contacts?: Array<{ phone: string; name: string }>;
      };
      const rows = (res.contacts ?? [])
        .map((c) => {
          const parsedPhone = parseContactPhoneInput(`+${c.phone}`);
          if (!parsedPhone) return null;
          return {
            name: c.name || parsedPhone,
            phone: parsedPhone,
            email: '',
            company: '',
            tagNames: defaultTag.trim()
              ? [defaultTag.trim(), 'WA-Synced']
              : ['WA-Synced'],
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      setParsed({
        format: 'smart_paste',
        rows,
        duplicateCount: 0,
        invalidCount: 0,
      });
      toast.success(`Fetched ${rows.length} WhatsApp contacts`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fetch contacts');
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleFetchWaGroups = async () => {
    setBridgeBusy(true);
    try {
      const res = (await callBridge('groups')) as { groups?: WaBridgeGroup[] };
      setBridgeGroups(res.groups ?? []);
      toast.success(`Loaded ${(res.groups ?? []).length} WhatsApp groups`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to fetch groups');
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleLoadSelectedGroups = () => {
    const chosen = bridgeGroups.filter((g) => selectedGroupIds.includes(g.id));
    if (chosen.length === 0) {
      toast.error('Select at least one WhatsApp group');
      return;
    }
    const seen = new Set<string>();
    const rows = [];
    for (const g of chosen) {
      for (const p of g.participants) {
        const parsedPhone = parseContactPhoneInput(`+${p.phone}`);
        if (!parsedPhone || seen.has(parsedPhone)) continue;
        seen.add(parsedPhone);
        rows.push({
          name: p.name || parsedPhone,
          phone: parsedPhone,
          email: '',
          company: '',
          tagNames: [g.subject, ...(defaultTag.trim() ? [defaultTag.trim()] : [])],
        });
      }
    }
    if (!targetListId && chosen.length === 1) {
      setTargetListId('__new__');
      setNewListName(chosen[0].subject);
    }
    setParsed({
      format: 'whatsapp_group_txt',
      rows,
      duplicateCount: 0,
      invalidCount: 0,
    });
    toast.success(`Prepared ${rows.length} group members for import`);
  };

  const handleGoogleSync = async () => {
    if (!googleClientId.trim()) {
      toast.error(
        'Enter your Google OAuth Client ID (or set NEXT_PUBLIC_GOOGLE_CLIENT_ID), or use Google Contacts .vcf/.csv export below.',
      );
      return;
    }
    setGoogleSyncing(true);
    try {
      const rows = await fetchGoogleContactsViaOAuth(googleClientId);
      setParsed({
        format: 'vcf',
        rows,
        duplicateCount: 0,
        invalidCount: 0,
      });
      if (!targetListId) {
        setTargetListId('__new__');
        setNewListName('Google Contacts');
      }
      toast.success(`Synced ${rows.length} contacts from Google`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Google sync failed');
    } finally {
      setGoogleSyncing(false);
    }
  };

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="h-4 w-4" />
            </span>
            Ultra-Advanced Contact, Google &amp; WhatsApp Group Sync
          </DialogTitle>
          <DialogDescription>
            Pair a personal WhatsApp via Linked Devices QR, sync Google Contacts,
            or import vCard (.vcf) &amp; WhatsApp Group exports into any Contact
            List.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-1.5 border-b border-border pb-2">
          <Button
            type="button"
            size="sm"
            variant={tab === 'wa_qr' ? 'default' : 'outline'}
            onClick={() => setTab('wa_qr')}
          >
            <QrCode className="mr-1.5 h-3.5 w-3.5" />
            WhatsApp QR Sync
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'google' ? 'default' : 'outline'}
            onClick={() => setTab('google')}
          >
            <Users className="mr-1.5 h-3.5 w-3.5" />
            Google Contacts
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'group' ? 'default' : 'outline'}
            onClick={() => setTab('group')}
          >
            <FileText className="mr-1.5 h-3.5 w-3.5" />
            Group .txt / Paste
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tab === 'vcf' ? 'default' : 'outline'}
            onClick={() => setTab('vcf')}
          >
            <Smartphone className="mr-1.5 h-3.5 w-3.5" />
            Phone vCard (.vcf)
          </Button>
        </div>

        {tab === 'wa_qr' && (
          <div className="space-y-3 py-1">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] text-muted-foreground">
                  WhatsApp Bridge URL (local PC or VPS)
                </label>
                <Input
                  value={bridgeUrl}
                  onChange={(e) => setBridgeUrl(e.target.value)}
                  placeholder="http://localhost:3101"
                  className="h-9 text-base md:text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">
                  Bridge Secret (opt.)
                </label>
                <Input
                  type="password"
                  value={bridgeSecret}
                  onChange={(e) => setBridgeSecret(e.target.value)}
                  placeholder="WA_BRIDGE_SECRET"
                  className="h-9 text-base md:text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={bridgeBusy}
                onClick={() => void handleGenerateWaQr()}
              >
                {bridgeBusy ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <QrCode className="mr-1.5 h-3.5 w-3.5" />
                )}
                Generate WhatsApp Link QR
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    const res = await callBridge('qr');
                    setBridgeStatus(res.status || 'disconnected');
                    setQrDataUrl(res.qrDataUrl ?? null);
                    setBridgeMe(res.me ?? null);
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : 'Bridge offline',
                    );
                  }
                }}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                Check Status ({bridgeStatus})
              </Button>
            </div>

            {qrDataUrl && bridgeStatus !== 'connected' && (
              <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt="Scan with WhatsApp Linked Devices"
                  className="h-44 w-44 rounded-lg border border-border bg-white p-1.5 shrink-0"
                />
                <div className="space-y-1.5 text-xs text-muted-foreground">
                  <p className="text-sm font-semibold text-foreground">
                    Scan from WhatsApp → Settings → Linked Devices
                  </p>
                  <p>
                    Open WhatsApp on your phone, tap{' '}
                    <strong>Linked Devices → Link a Device</strong>, and scan this
                    QR code. Status refreshes automatically.
                  </p>
                </div>
              </div>
            )}

            {bridgeStatus === 'connected' && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    Connected: {bridgeMe?.name || bridgeMe?.id || 'WhatsApp Linked'}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={bridgeBusy}
                      onClick={() => void handleFetchWaContacts()}
                    >
                      Fetch All Contacts
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={bridgeBusy}
                      onClick={() => void handleFetchWaGroups()}
                    >
                      Fetch All Groups
                    </Button>
                  </div>
                </div>

                {bridgeGroups.length > 0 && (
                  <div className="space-y-2 border-t border-emerald-500/20 pt-2">
                    <p className="text-[11px] font-medium text-foreground">
                      Select WhatsApp Group(s) to Import Members:
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1 rounded border border-border bg-background p-2">
                      {bridgeGroups.map((g) => (
                        <label
                          key={g.id}
                          className="flex items-center justify-between gap-2 text-xs cursor-pointer py-0.5"
                        >
                          <span className="flex items-center gap-2 truncate">
                            <input
                              type="checkbox"
                              checked={selectedGroupIds.includes(g.id)}
                              onChange={(e) =>
                                setSelectedGroupIds((prev) =>
                                  e.target.checked
                                    ? [...prev, g.id]
                                    : prev.filter((id) => id !== g.id),
                                )
                              }
                            />
                            <span className="truncate font-medium">
                              {g.subject}
                            </span>
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {g.participants.length} members
                          </Badge>
                        </label>
                      ))}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleLoadSelectedGroups}
                    >
                      Load Selected Group Members
                    </Button>
                  </div>
                )}
              </div>
            )}

            <p className="text-[11px] text-muted-foreground">
              Run the companion bridge once on your PC or VPS:{' '}
              <code>cd scripts/wa-bridge &amp;&amp; npm install &amp;&amp; npm start</code>
            </p>
          </div>
        )}

        {tab === 'google' && (
          <div className="space-y-3 py-1">
            <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
              <p className="text-sm font-semibold text-foreground">
                1-Click Sign in with Google &amp; Sync Contacts
              </p>
              <div className="space-y-1.5">
                <label className="block text-[11px] text-muted-foreground">
                  Google OAuth Web Client ID
                </label>
                <Input
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder="xxxxx.apps.googleusercontent.com"
                  className="h-9 text-base md:text-xs"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={googleSyncing}
                  onClick={() => void handleGoogleSync()}
                >
                  {googleSyncing && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Sign in with Google &amp; Fetch Contacts
                </Button>
                <a
                  href="https://contacts.google.com"
                  target="_blank"
                  rel="noreferrer"
                >
                  <Button type="button" size="sm" variant="outline">
                    <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                    Export .vcf from Google Contacts
                  </Button>
                </a>
              </div>
            </div>
          </div>
        )}

        {(tab === 'vcf' || tab === 'group') && (
          <div className="space-y-3 py-1">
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
                  className="w-full rounded-md border border-border bg-background p-2.5 text-base md:text-xs font-mono"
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
          </div>
        )}

        {/* Shared Target List, Auto-Tag & Preview */}
        <div className="grid gap-3 sm:grid-cols-2 border-t border-border pt-3">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Assign to Contact List
            </label>
            <select
              value={targetListId}
              onChange={(e) => setTargetListId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-muted px-2.5 text-base md:text-xs text-foreground"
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
                className="mt-2 h-9 text-base md:text-xs"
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
              className="h-9 text-base md:text-xs"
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
              <Badge variant="outline" className="text-[10px]">
                {parsed.format}
              </Badge>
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

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type="button"
            disabled={importing || !parsed || parsed.rows.length === 0}
            onClick={() => void handleImport()}
          >
            {importing && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Import {parsed?.rows.length ? `${parsed.rows.length} ` : ''}Contacts
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
