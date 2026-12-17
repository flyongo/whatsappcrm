'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  Loader2,
  LogOut,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { downloadCsv } from '@/lib/export/csv';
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
import {
  fetchGoogleContactsViaOAuth,
  isDeviceContactPickerSupported,
  pickDeviceContacts,
} from './google-contacts-sync';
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

export type UltraTab = 'wa_qr' | 'google' | 'leads' | 'group' | 'vcf';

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
  initialTab?: UltraTab;
}

const SOURCE_TABS: Array<{
  id: UltraTab;
  label: string;
  sub: string;
  icon: typeof QrCode;
}> = [
  { id: 'wa_qr', label: 'WhatsApp QR', sub: 'Personal & Groups', icon: QrCode },
  { id: 'google', label: 'Google Contacts', sub: 'OAuth & CSV', icon: Users },
  { id: 'leads', label: 'Lead Finder', sub: 'Maps, OSM & Web', icon: MapPin },
  { id: 'group', label: 'Group / Bulk', sub: 'Paste & Directories', icon: FileText },
  { id: 'vcf', label: 'Phone & vCard', sub: 'Picker & .vcf', icon: Smartphone },
];

const BRIDGE_CMD = 'cd scripts/wa-bridge && npm install && npm start';

export function UltraAddContactModal({
  open,
  onOpenChange,
  onImported,
  initialTab = 'wa_qr',
}: UltraAddContactModalProps) {
  const supabase = createClient();
  const { accountId } = useAuth();

  const [tab, setTab] = useState<UltraTab>(initialTab);
  const [rawText, setRawText] = useState('');
  const [defaultTag, setDefaultTag] = useState('');
  const [lists, setLists] = useState<ContactList[]>([]);
  const [targetListId, setTargetListId] = useState('');
  const [newListName, setNewListName] = useState('');
  const [parsed, setParsed] = useState<SmartParseResult | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // WhatsApp Linked-Devices QR Bridge state
  const [bridgeUrl, setBridgeUrl] = useState('http://localhost:3101');
  const [cloudBridgeMode, setCloudBridgeMode] = useState(false);
  const [cloudBridgeError, setCloudBridgeError] = useState<string | null>(null);
  const [bridgeSecret, setBridgeSecret] = useState('');
  const [showBridgeConfig, setShowBridgeConfig] = useState(false);
  const [bridgeOnline, setBridgeOnline] = useState<boolean | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<
    'disconnected' | 'connecting' | 'qr_ready' | 'connected'
  >('disconnected');
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [bridgeMe, setBridgeMe] = useState<{ id?: string; name?: string } | null>(
    null,
  );
  const [bridgeBusy, setBridgeBusy] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [bridgeVersion, setBridgeVersion] = useState<string | null>(null);
  const [bridgeGroups, setBridgeGroups] = useState<WaBridgeGroup[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [groupSearch, setGroupSearch] = useState('');

  // Google Contacts OAuth state
  const [googleClientId, setGoogleClientId] = useState(
    process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '',
  );
  const [showGoogleGuide, setShowGoogleGuide] = useState(false);
  const [googleSyncing, setGoogleSyncing] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [includeOtherContacts, setIncludeOtherContacts] = useState(false);

  // Default country code for 10-digit local numbers
  const [defaultCountryCode, setDefaultCountryCode] = useState('91');

  // B2B Lead Discovery state (Google Places, OpenStreetMap, Web Search, Website, Directories)
  const [leadSource, setLeadSource] = useState<
    'smart_free' | 'openstreetmap' | 'linkedin_b2b' | 'google_places' | 'web_search' | 'website_extract'
  >('smart_free');
  const [leadKeyword, setLeadKeyword] = useState('');
  const [leadCity, setLeadCity] = useState('');
  const [placesApiKey, setPlacesApiKey] = useState('');
  const [showPlacesGuide, setShowPlacesGuide] = useState(false);
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [leadSearching, setLeadSearching] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const [syncToken, setSyncToken] = useState('');
  const [syncedBatches, setSyncedBatches] = useState<
    Array<{
      id: string;
      source: string;
      query_label?: string | null;
      created_at: string;
      leads: Array<{
        name: string;
        phone: string;
        email?: string;
        company?: string;
        title?: string;
        website?: string;
        linkedinUrl?: string;
        rating?: number;
        source: string;
      }>;
    }>
  >([]);
  const [syncChecking, setSyncChecking] = useState(false);
  const [filterRequirePhone, setFilterRequirePhone] = useState(false);
  const [filterRequireEmail, setFilterRequireEmail] = useState(false);
  const [filterRequireWebsite, setFilterRequireWebsite] = useState(false);
  const [filterMinRating, setFilterMinRating] = useState<'any' | '4.0'>('any');
  const [leadSeniority, setLeadSeniority] = useState('');

  // WhatsApp availability verification state
  const [onlyWhatsAppNumbers, setOnlyWhatsAppNumbers] = useState(true);
  const [waVerifying, setWaVerifying] = useState(false);
  const [waVerifySummary, setWaVerifySummary] = useState<{
    verified: number;
    removed: number;
  } | null>(null);

  const pickerSupported = useMemo(() => isDeviceContactPickerSupported(), []);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);

    if (typeof window !== 'undefined') {
      const savedUrl = window.localStorage.getItem('flyongo_wa_bridge_url');
      if (savedUrl && savedUrl.replace(/\/$/, '') !== window.location.origin) {
        setBridgeUrl(savedUrl);
      } else if (savedUrl && savedUrl.replace(/\/$/, '') === window.location.origin) {
        window.localStorage.removeItem('flyongo_wa_bridge_url');
        setBridgeUrl('http://localhost:3101');
      }

      const savedGoogleId = window.localStorage.getItem('flyongo_google_client_id');
      if (savedGoogleId && !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
        setGoogleClientId(savedGoogleId);
      }
      if (!savedGoogleId && !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) {
        setShowGoogleGuide(true);
      }

      const savedPlacesKey = window.localStorage.getItem('flyongo_places_api_key');
      if (savedPlacesKey) setPlacesApiKey(savedPlacesKey);

      const savedCc = window.localStorage.getItem('flyongo_default_cc');
      if (savedCc) setDefaultCountryCode(savedCc);
    }

    fetch('/api/contacts/lists', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => setLists(j.lists ?? []))
      .catch(() => {});
  }, [open, initialTab]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success('Copied to clipboard');
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      toast.error('Copy failed');
    }
  };

  const callBridge = useCallback(
    async (
      action:
        | 'health'
        | 'connect'
        | 'qr'
        | 'contacts'
        | 'groups'
        | 'logout'
        | 'check-whatsapp',
      extraBody?: { phones?: string[] },
    ) => {
      if (cloudBridgeMode) {
        const res = await fetch('/api/contacts/wa-bridge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bridge_url: 'cloud',
            action,
            ...(extraBody ?? {}),
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.error || `Bridge error (${res.status})`);
        return json;
      }

      const cleanUrl = bridgeUrl.trim().replace(/\/$/, '');
      if (typeof window !== 'undefined' && cleanUrl === window.location.origin) {
        throw new Error(
          'Bridge URL cannot be the CRM website itself. Use http://localhost:3101 on your PC or a hosted wa-bridge URL.',
        );
      }
      if (typeof window !== 'undefined' && cleanUrl) {
        window.localStorage.setItem('flyongo_wa_bridge_url', cleanUrl);
      }
      const isLocal =
        cleanUrl.startsWith('http://localhost') ||
        cleanUrl.startsWith('http://127.0.0.1');

      if (isLocal) {
        const isPost =
          action === 'connect' || action === 'logout' || action === 'check-whatsapp';
        const headers: Record<string, string> = {};
        if (bridgeSecret.trim()) headers['x-bridge-secret'] = bridgeSecret.trim();
        if (action === 'check-whatsapp') headers['Content-Type'] = 'application/json';
        const res = await fetch(`${cleanUrl}/${action}`, {
          method: isPost ? 'POST' : 'GET',
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          body:
            action === 'check-whatsapp'
              ? JSON.stringify({ phones: extraBody?.phones ?? [] })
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
          ...(extraBody ?? {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Bridge error (${res.status})`);
      return json;
    },
    [bridgeUrl, bridgeSecret, cloudBridgeMode],
  );

  const checkBridgeHealth = useCallback(async () => {
    try {
      const cloudRes = await fetch('/api/contacts/wa-bridge');
      if (cloudRes.ok) {
        const cloudJson = await cloudRes.json();
        if (cloudJson.configured) {
          setCloudBridgeError(cloudJson.online ? null : cloudJson.error ?? 'Cloud bridge offline');
        } else {
          setCloudBridgeError(null);
        }
        if (cloudJson.configured && cloudJson.online) {
          setCloudBridgeMode(true);
          setBridgeOnline(true);
          setBridgeError(cloudJson.error ?? null);
          setBridgeVersion(cloudJson.bridgeVersion ?? null);
          if (cloudJson.status) setBridgeStatus(cloudJson.status);
          if (cloudJson.me) setBridgeMe(cloudJson.me);
          if (cloudJson.qrDataUrl) setQrDataUrl(cloudJson.qrDataUrl);
          return;
        }
      }
    } catch {
      // fall back to local / custom bridge check
    }
    setCloudBridgeMode(false);
    try {
      const res = await callBridge('health');
      setBridgeOnline(true);
      setBridgeError(res.error ?? null);
      setBridgeVersion(res.bridgeVersion ?? null);
      if (res.status) setBridgeStatus(res.status);
      if (res.me) setBridgeMe(res.me);
      if (res.status === 'qr_ready') {
        const qrRes = await callBridge('qr');
        setQrDataUrl(qrRes.qrDataUrl ?? null);
      }
    } catch {
      // Auto-fallback: if a stale/wrong URL was saved, probe localhost:3101 directly
      if (bridgeUrl.trim().replace(/\/$/, '') !== 'http://localhost:3101') {
        try {
          const localRes = await fetch('http://localhost:3101/health');
          if (localRes.ok) {
            const localJson = await localRes.json();
            setBridgeUrl('http://localhost:3101');
            if (typeof window !== 'undefined') {
              window.localStorage.setItem('flyongo_wa_bridge_url', 'http://localhost:3101');
            }
            setBridgeOnline(true);
            if (localJson.status) setBridgeStatus(localJson.status);
            if (localJson.me) setBridgeMe(localJson.me);
            if (localJson.qrDataUrl) setQrDataUrl(localJson.qrDataUrl);
            return;
          }
        } catch {
          // localhost bridge also offline
        }
      }
      setBridgeOnline(false);
    }
  }, [bridgeUrl, callBridge]);

  useEffect(() => {
    if (!open || tab !== 'wa_qr') return;
    void checkBridgeHealth();
  }, [open, tab, checkBridgeHealth]);

  // Poll QR / connection status while waiting for scan
  useEffect(() => {
    if (!open || tab !== 'wa_qr') return;
    if (bridgeStatus !== 'connecting' && bridgeStatus !== 'qr_ready') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await callBridge('qr');
        setBridgeOnline(true);
        setBridgeError(res.error ?? null);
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
    setBridgeError(null);
    try {
      const res = await callBridge('connect');
      setBridgeOnline(true);
      setBridgeError(res.error ?? null);
      setBridgeStatus(res.status || 'connecting');
      setQrDataUrl(res.qrDataUrl ?? null);
      setBridgeMe(res.me ?? null);
      toast.success('WhatsApp QR ready — scan with WhatsApp → Linked Devices');
    } catch (err) {
      setBridgeOnline(false);
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not reach WhatsApp Bridge. Start scripts/wa-bridge first.',
      );
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleDisconnectWa = async () => {
    setBridgeBusy(true);
    try {
      await callBridge('logout');
      setBridgeStatus('disconnected');
      setQrDataUrl(null);
      setBridgeMe(null);
      setBridgeGroups([]);
      setSelectedGroupIds([]);
      toast.success('WhatsApp session disconnected');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Disconnect failed');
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

  const filteredGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return bridgeGroups;
    return bridgeGroups.filter((g) => g.subject.toLowerCase().includes(q));
  }, [bridgeGroups, groupSearch]);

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
    const cleanId = googleClientId.trim();
    if (!cleanId) {
      setShowGoogleGuide(true);
      toast.error(
        'Paste your Google OAuth Client ID first (see the 2-minute setup guide below), or upload a .vcf export.',
      );
      return;
    }
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('flyongo_google_client_id', cleanId);
    }
    setGoogleSyncing(true);
    setGoogleError(null);
    try {
      const rows = await fetchGoogleContactsViaOAuth(cleanId, {
        defaultCountryCode,
        includeOtherContacts,
      });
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
      const msg = err instanceof Error ? err.message : 'Google sync failed';
      setGoogleError(msg);
      toast.error(msg);
    } finally {
      setGoogleSyncing(false);
    }
  };

  const fetchLeadSyncStatus = useCallback(async () => {
    setSyncChecking(true);
    try {
      const res = await fetch('/api/contacts/lead-sync', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as {
        syncToken?: string;
        batches?: typeof syncedBatches;
      };
      if (json.syncToken) setSyncToken(json.syncToken);
      if (Array.isArray(json.batches)) setSyncedBatches(json.batches);
    } catch {
      // ignore non-fatal
    } finally {
      setSyncChecking(false);
    }
  }, []);

  useEffect(() => {
    if (open && tab === 'leads') {
      void fetchLeadSyncStatus();
    }
  }, [open, tab, fetchLeadSyncStatus]);

  const applyLeadFilters = <
    T extends {
      phone?: string;
      email?: string;
      website?: string;
      rating?: number;
    },
  >(
    items: T[],
  ): T[] =>
    items.filter((item) => {
      if (filterRequirePhone && !item.phone) return false;
      if (filterRequireEmail && !item.email) return false;
      if (filterRequireWebsite && !item.website) return false;
      if (filterMinRating === '4.0' && (typeof item.rating !== 'number' || item.rating < 4.0)) {
        return false;
      }
      return true;
    });

  const handleLoadSyncedBatch = async (batch: (typeof syncedBatches)[number]) => {
    const filtered = applyLeadFilters(batch.leads);
    if (filtered.length === 0) {
      toast.error('No leads in that synced batch match your active filters.');
      return;
    }
    const tagLabel = batch.query_label || batch.source || 'synced-leads';
    setParsed({
      format: 'smart_paste',
      rows: filtered.map((l) => ({
        name: l.name,
        phone: l.phone || '',
        email: l.email || '',
        company: l.company || l.title || l.name,
        tagNames: [tagLabel, l.source],
      })),
      duplicateCount: 0,
      invalidCount: 0,
    });
    if (!targetListId) {
      setTargetListId('__new__');
      setNewListName(tagLabel);
    }
    await fetch(`/api/contacts/lead-sync?id=${encodeURIComponent(batch.id)}`, {
      method: 'DELETE',
    }).catch(() => {});
    setSyncedBatches((prev) => prev.filter((b) => b.id !== batch.id));
    toast.success(`Loaded ${filtered.length} synced leads into CRM preview!`);
  };

  const handleLeadSearch = async () => {
    if (leadSource === 'google_places' && placesApiKey.trim() && typeof window !== 'undefined') {
      window.localStorage.setItem('flyongo_places_api_key', placesApiKey.trim());
    }
    setLeadSearching(true);
    setLeadError(null);
    try {
      const effectiveKeyword = [leadKeyword.trim(), leadSeniority.trim()].filter(Boolean).join(' ');
      const res = await fetch('/api/contacts/lead-discovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: leadSource,
          keyword: effectiveKeyword || leadKeyword,
          city: leadCity,
          apiKey: placesApiKey.trim() || undefined,
          websiteUrl,
          defaultCountryCode,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || `Lead search failed (${res.status})`);
      const rawLeads = (json.leads ?? []) as Array<{
        name: string;
        phone: string;
        email?: string;
        company?: string;
        website?: string;
        rating?: number;
        source: string;
      }>;
      const leads = applyLeadFilters(rawLeads);
      if (leads.length === 0) {
        toast.error(
          rawLeads.length > 0
            ? `Found ${rawLeads.length} leads, but 0 matched your active filters.`
            : 'No business phone numbers found for that query. Try a broader keyword or city.',
        );
        return;
      }
      const tagLabel = [leadKeyword.trim(), leadCity.trim()].filter(Boolean).join('-') || leadSource;
      setParsed({
        format: 'smart_paste',
        rows: leads.map((l) => ({
          name: l.name,
          phone: l.phone,
          email: l.email || '',
          company: l.company || l.name,
          tagNames: [tagLabel, l.source],
        })),
        duplicateCount: 0,
        invalidCount: 0,
      });
      if (!targetListId && leadKeyword.trim()) {
        setTargetListId('__new__');
        setNewListName(`${leadKeyword.trim()} ${leadCity.trim()}`.trim());
      }
      toast.success(`Found ${leads.length} business leads matching your filters`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lead search failed';
      setLeadError(msg);
      toast.error(msg);
    } finally {
      setLeadSearching(false);
    }
  };

  const handleDevicePicker = async () => {
    try {
      const rows = await pickDeviceContacts(defaultCountryCode);
      if (rows.length === 0) {
        toast.error('No contacts with phone numbers were selected');
        return;
      }
      setParsed({
        format: 'vcf',
        rows,
        duplicateCount: 0,
        invalidCount: 0,
      });
      toast.success(`Selected ${rows.length} contacts from phone`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Phone picker failed');
    }
  };

  const handleFile = async (file: File) => {
    const text = await file.text();
    setRawText(text);
    const res =
      file.name.toLowerCase().endsWith('.vcf') || /BEGIN:VCARD/i.test(text)
        ? parseVcfContacts(text, defaultCountryCode)
        : parseWhatsAppGroupOrBulkText(
            text,
            defaultTag.trim() || undefined,
            defaultCountryCode,
          );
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
      defaultCountryCode,
    );
    setParsed(res);
    if (res.rows.length === 0) {
      toast.error('No valid phone numbers found.');
    }
  };

  const handleVerifyParsedOnWhatsApp = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    if (bridgeStatus !== 'connected') {
      toast.error('Link your WhatsApp QR in the WhatsApp QR tab first to verify numbers.');
      return;
    }
    setWaVerifying(true);
    setWaVerifySummary(null);
    try {
      const verifiedSet = new Set<string>();
      const phones = parsed.rows.map((r) => r.phone);
      for (let i = 0; i < phones.length; i += 250) {
        const chunk = phones.slice(i, i + 250);
        const res = (await callBridge('check-whatsapp', { phones: chunk })) as {
          verifiedPhones?: string[];
        };
        for (const vp of res.verifiedPhones ?? []) {
          verifiedSet.add(vp.replace(/\D/g, ''));
        }
      }
      const kept = parsed.rows.filter((r) =>
        verifiedSet.has(r.phone.replace(/\D/g, '')),
      );
      const removed = parsed.rows.length - kept.length;
      setParsed({ ...parsed, rows: kept });
      setWaVerifySummary({ verified: kept.length, removed });
      toast.success(
        `WhatsApp Check: ${kept.length} active on WhatsApp · ${removed} non-WhatsApp removed`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'WhatsApp verification failed');
    } finally {
      setWaVerifying(false);
    }
  };

  const handleCleanExistingNonWhatsAppContacts = async () => {
    if (!accountId) return;
    if (bridgeStatus !== 'connected') {
      toast.error('Link your WhatsApp QR first.');
      return;
    }
    setWaVerifying(true);
    try {
      const { data: rows, error } = await supabase
        .from('contacts')
        .select('id, phone')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      const list = rows ?? [];
      if (list.length === 0) {
        toast.info('No contacts in directory to check.');
        return;
      }
      const verifiedSet = new Set<string>();
      for (let i = 0; i < list.length; i += 250) {
        const chunk = list.slice(i, i + 250).map((c) => c.phone);
        const res = (await callBridge('check-whatsapp', { phones: chunk })) as {
          verifiedPhones?: string[];
        };
        for (const vp of res.verifiedPhones ?? []) {
          verifiedSet.add(vp.replace(/\D/g, ''));
        }
      }
      const nonWaIds = list
        .filter((c) => !verifiedSet.has(c.phone.replace(/\D/g, '')))
        .map((c) => c.id);
      if (nonWaIds.length === 0) {
        toast.success(`All ${list.length} checked CRM contacts are active on WhatsApp!`);
        return;
      }
      for (let i = 0; i < nonWaIds.length; i += 100) {
        await supabase
          .from('contacts')
          .delete()
          .eq('account_id', accountId)
          .in('id', nonWaIds.slice(i, i + 100));
      }
      toast.success(
        `Removed ${nonWaIds.length} non-WhatsApp contacts (${list.length - nonWaIds.length} verified active on WhatsApp).`,
      );
      onImported();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cleanup failed');
    } finally {
      setWaVerifying(false);
    }
  };

  const handleImport = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    if (!accountId) {
      toast.error('Workspace account not ready.');
      return;
    }
    setImporting(true);
    setImportProgress({ done: 0, total: parsed.rows.length, label: 'Checking existing contacts…' });
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) throw new Error('Not authenticated');

      // Paginate past Supabase's default 1,000-row limit so dedupe never misses
      const existingRows: Array<{ id: string; phone: string }> = [];
      for (let offset = 0; ; offset += 1000) {
        const { data: page, error: fetchErr } = await supabase
          .from('contacts')
          .select('id, phone')
          .eq('account_id', accountId)
          .order('id', { ascending: true })
          .range(offset, offset + 999);
        if (fetchErr) throw fetchErr;
        if (!page || page.length === 0) break;
        existingRows.push(...page);
        if (page.length < 1000) break;
      }

      const existingKeys = new Set(
        existingRows.map((r) => normalizeKey(r.phone)),
      );
      const { unique } = dedupeByPhone(parsed.rows);
      let uniqueRows = unique.filter(
        (r) => !existingKeys.has(normalizeKey(r.phone)),
      );
      const existingDupes = unique.length - uniqueRows.length;

      // Enforce WhatsApp-registered check when enabled and bridge is connected
      let skippedNonWa = 0;
      if (onlyWhatsAppNumbers && bridgeStatus === 'connected' && tab !== 'wa_qr' && uniqueRows.length > 0) {
        setImportProgress({
          done: 0,
          total: uniqueRows.length,
          label: `Verifying ${uniqueRows.length} numbers on WhatsApp…`,
        });
        const verifiedSet = new Set<string>();
        const phones = uniqueRows.map((r) => r.phone);
        for (let i = 0; i < phones.length; i += 250) {
          const res = (await callBridge('check-whatsapp', {
            phones: phones.slice(i, i + 250),
          })) as { verifiedPhones?: string[] };
          for (const vp of res.verifiedPhones ?? []) {
            verifiedSet.add(vp.replace(/\D/g, ''));
          }
        }
        const beforeCount = uniqueRows.length;
        uniqueRows = uniqueRows.filter((r) =>
          verifiedSet.has(r.phone.replace(/\D/g, '')),
        );
        skippedNonWa = beforeCount - uniqueRows.length;
        if (uniqueRows.length === 0) {
          toast.info(`0 new WhatsApp-registered numbers (${skippedNonWa} skipped as non-WhatsApp).`);
          setImporting(false);
          setImportProgress(null);
          return;
        }
      }

      const insertedAll: Array<{ id: string; phone: string }> = [];
      const BATCH_SIZE = 200;

      for (let i = 0; i < uniqueRows.length; i += BATCH_SIZE) {
        const batch = uniqueRows.slice(i, i + BATCH_SIZE);
        setImportProgress({
          done: i,
          total: uniqueRows.length,
          label: `Importing ${Math.min(i + batch.length, uniqueRows.length)} / ${uniqueRows.length} new contacts…`,
        });

        const insertPayload = batch.map((r) => ({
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
        if (inserted) insertedAll.push(...inserted);
      }

      const insertedIds = insertedAll.map((c) => c.id);

      const allTagNames = new Set<string>();
      for (const r of uniqueRows) {
        for (const tg of r.tagNames) allTagNames.add(tg);
      }
      if (defaultTag.trim()) allTagNames.add(defaultTag.trim());

      if (allTagNames.size > 0 && insertedAll.length > 0) {
        setImportProgress({
          done: uniqueRows.length,
          total: uniqueRows.length,
          label: 'Applying tags…',
        });
        const { tagIdByKey } = await resolveImportTagIds(supabase, {
          accountId,
          userId: user.id,
          tagNames: [...allTagNames],
          canCreateTags: true,
        });
        const idByPhone = new Map(insertedAll.map((c) => [c.phone, c.id]));
        const assignments = uniqueRows
          .map((r) => ({
            contactId: idByPhone.get(r.phone) ?? '',
            tagNames: defaultTag.trim()
              ? [...new Set([...r.tagNames, defaultTag.trim()])]
              : r.tagNames,
          }))
          .filter((a) => Boolean(a.contactId) && a.tagNames.length > 0);

        for (let i = 0; i < assignments.length; i += 500) {
          await assignImportedContactTags(
            supabase,
            assignments.slice(i, i + 500),
            tagIdByKey,
          );
        }
      }

      const allTargetIds = new Set<string>(insertedIds);
      if (existingRows.length > 0 && parsed.rows.length > 0) {
        const wantedKeys = new Set(parsed.rows.map((r) => normalizeKey(r.phone)));
        for (const ex of existingRows) {
          if (wantedKeys.has(normalizeKey(ex.phone))) allTargetIds.add(ex.id);
        }
      }

      const targetIds = [...allTargetIds];
      if (targetIds.length > 0) {
        if (targetListId === '__new__' && newListName.trim()) {
          setImportProgress({
            done: uniqueRows.length,
            total: uniqueRows.length,
            label: `Creating list "${newListName.trim()}" (${targetIds.length} members)…`,
          });
          const listRes = await fetch('/api/contacts/lists', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: newListName.trim(),
              contactIds: targetIds,
            }),
          });
          if (!listRes.ok) {
            const listJson = await listRes.json().catch(() => ({}));
            throw new Error(listJson.error || 'Failed to create contact list');
          }
        } else if (targetListId && targetListId !== '__new__') {
          setImportProgress({
            done: uniqueRows.length,
            total: uniqueRows.length,
            label: `Adding ${targetIds.length} contacts to list…`,
          });
          const listRes = await fetch('/api/contacts/lists', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              listId: targetListId,
              contactIds: targetIds,
            }),
          });
          if (!listRes.ok) {
            const listJson = await listRes.json().catch(() => ({}));
            throw new Error(listJson.error || 'Failed to add contacts to list');
          }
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
      const msg =
        err instanceof Error
          ? err.message
          : (err as { message?: string })?.message || 'Import failed';
      toast.error(msg);
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const currentOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/15 text-primary ring-1 ring-primary/30">
              <Sparkles className="h-4 w-4" />
            </span>
            <span>Contact &amp; Group Sync Hub</span>
          </DialogTitle>
          <DialogDescription>
            Connect WhatsApp via QR, sync Google Contacts, or drop a vCard / group
            export — clean, guided, and saved straight to any Contact List.
          </DialogDescription>
        </DialogHeader>

        {/* Modern 5-Tile Source Switcher */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {SOURCE_TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`group flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all duration-150 active:scale-[0.98] ${
                  active
                    ? 'border-primary bg-primary/10 shadow-sm ring-1 ring-primary/30'
                    : 'border-border bg-card hover:bg-muted/50'
                }`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground group-hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-semibold text-foreground leading-tight">
                  {item.label}
                </span>
                <span className="text-[10px] text-muted-foreground leading-tight">
                  {item.sub}
                </span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: WHATSAPP QR SYNC */}
        {tab === 'wa_qr' && (
          <div className="space-y-3 animate-in fade-in-50 duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    bridgeStatus === 'connected'
                      ? 'bg-emerald-500'
                      : bridgeOnline
                        ? 'bg-sky-500'
                        : 'bg-amber-500'
                  }`}
                />
                <span className="text-xs font-medium text-foreground">
                  {bridgeStatus === 'connected'
                    ? `WhatsApp Linked (${bridgeMe?.name || bridgeMe?.id || 'Active'})`
                    : bridgeStatus === 'qr_ready'
                      ? 'QR Code Ready — Waiting for Scan'
                      : bridgeStatus === 'connecting'
                        ? 'Completing WhatsApp Login…'
                        : bridgeOnline
                          ? cloudBridgeMode
                            ? 'Cloud Bridge Online 24/7 — Ready to Generate QR'
                            : 'Bridge Online — Ready to Generate QR'
                          : cloudBridgeError
                            ? `Cloud Bridge Issue: ${cloudBridgeError}`
                            : 'Bridge Offline (Local or VPS Needed)'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => void checkBridgeHealth()}
                >
                  <RefreshCw className="mr-1 h-3 w-3" />
                  Refresh
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => setShowBridgeConfig((v) => !v)}
                >
                  <Settings2 className="mr-1 h-3 w-3" />
                  Server URL
                </Button>
              </div>
            </div>

            {showBridgeConfig && (
              <div className="space-y-2.5 rounded-xl border border-border bg-muted/20 p-3">
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Bridge URL (http://localhost:3101 on PC, or hosted https://...)
                    </label>
                    <Input
                      value={bridgeUrl}
                      onChange={(e) => setBridgeUrl(e.target.value)}
                      placeholder="http://localhost:3101"
                      className="h-9 text-base md:text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Bridge Secret (optional)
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
                {bridgeUrl.trim().replace(/\/$/, '') === currentOrigin && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                    <span>
                      Do not enter the CRM website URL here. Use{' '}
                      <code>http://localhost:3101</code> when running the bridge on
                      your PC.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-[11px]"
                      onClick={() => {
                        setBridgeUrl('http://localhost:3101');
                        if (typeof window !== 'undefined') {
                          window.localStorage.setItem(
                            'flyongo_wa_bridge_url',
                            'http://localhost:3101',
                          );
                        }
                        void checkBridgeHealth();
                      }}
                    >
                      Reset to localhost:3101
                    </Button>
                  </div>
                )}
              </div>
            )}

            {bridgeOnline === false && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-foreground">
                    How to Connect Your Personal WhatsApp QR (2 Easy Ways)
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Vercel serverless cannot keep a WhatsApp WebSocket open, so the
                    lightweight bridge runs either on your PC (works directly with{' '}
                    <strong>{currentOrigin}</strong> in Chrome/Edge) or on a cloud
                    host for mobile.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-foreground">
                    Option 1 (Fastest — On this PC): Run in your project folder or
                    double-click <code>scripts/wa-bridge/start-bridge.bat</code>
                  </p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                    <code className="text-[11px] font-mono text-foreground truncate">
                      {BRIDGE_CMD}
                    </code>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 shrink-0 px-2.5 text-[11px]"
                      onClick={() => void copyText('bridge_cmd', BRIDGE_CMD)}
                    >
                      {copiedKey === 'bridge_cmd' ? (
                        <Check className="mr-1 h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="mr-1 h-3 w-3" />
                      )}
                      Copy
                    </Button>
                  </div>
                </div>

                <div className="space-y-1 text-[11px] text-muted-foreground">
                  <p>
                    <strong className="text-foreground">
                      Option 2 (For Mobile / Anywhere):
                    </strong>{' '}
                    Deploy <code>scripts/wa-bridge</code> to Railway/Render (Dockerfile
                    included) or run <code>npx localtunnel --port 3101</code>, then
                    paste that <code>https://...</code> URL in{' '}
                    <button
                      type="button"
                      className="underline text-primary font-medium"
                      onClick={() => setShowBridgeConfig(true)}
                    >
                      Server URL
                    </button>
                    .
                  </p>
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
                    I Started It — Generate QR
                  </Button>
                  {bridgeUrl.trim().replace(/\/$/, '') !== 'http://localhost:3101' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setBridgeUrl('http://localhost:3101');
                        if (typeof window !== 'undefined') {
                          window.localStorage.setItem(
                            'flyongo_wa_bridge_url',
                            'http://localhost:3101',
                          );
                        }
                        void checkBridgeHealth();
                      }}
                    >
                      Use Local PC (localhost:3101)
                    </Button>
                  )}
                </div>
              </div>
            )}

            {bridgeOnline === true && bridgeVersion !== '2.2.0' && bridgeVersion !== '2.1.0' && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                <strong>Older bridge detected on port 3101.</strong> Close your
                running bridge terminal and run <code>npm run wa-bridge</code> (or{' '}
                <code>start-bridge.bat</code>) to upgrade to Baileys 7.1.1 &amp; fix{' '}
                <code>515 restart required</code>.
              </div>
            )}

            {bridgeError && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive">
                <span>{bridgeError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-[11px]"
                  disabled={bridgeBusy}
                  onClick={async () => {
                    await handleDisconnectWa();
                    await handleGenerateWaQr();
                  }}
                >
                  Reset &amp; New QR
                </Button>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
              <span>
                <strong className="text-foreground">Read-Only Safe-Sync Mode:</strong>{' '}
                Never sends outbound messages, keeps your phone offline/quiet, and
                caches group lists. Always use official{' '}
                <strong>Meta WhatsApp Cloud API</strong> in Settings for broadcasts.
              </span>
            </div>

            {bridgeOnline !== false && bridgeStatus !== 'connected' && !qrDataUrl && (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center space-y-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <QrCode className="h-5 w-5" />
                </div>
                <div className="space-y-1 max-w-sm">
                  <p className="text-sm font-semibold text-foreground">
                    Link Personal WhatsApp via QR
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Scan once from your phone to pull all saved WhatsApp contacts and
                    group member numbers.
                  </p>
                </div>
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
                  Generate WhatsApp QR Code
                </Button>
              </div>
            )}

            {qrDataUrl && bridgeStatus !== 'connected' && (
              <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt="Scan with WhatsApp Linked Devices"
                  className="h-44 w-44 rounded-xl border border-border bg-white p-2 shadow-sm shrink-0"
                />
                <div className="space-y-2 text-xs text-muted-foreground">
                  <p className="text-sm font-semibold text-foreground">
                    Scan from WhatsApp on your phone
                  </p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Open WhatsApp &rarr; tap <strong>Settings</strong> or <strong>⋮</strong></li>
                    <li>Tap <strong>Linked Devices &rarr; Link a Device</strong></li>
                    <li>Point your camera at this QR code</li>
                  </ol>
                  <p className="flex items-center gap-1.5 text-[11px] text-primary font-medium">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Auto-detecting scan…
                  </p>
                </div>
              </div>
            )}

            {bridgeStatus === 'connected' && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={bridgeBusy}
                      onClick={() => void handleFetchWaContacts()}
                    >
                      {bridgeBusy ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Users className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Sync All Contacts
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={bridgeBusy}
                      onClick={() => void handleFetchWaGroups()}
                    >
                      Load WhatsApp Groups
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={waVerifying}
                      onClick={() => void handleCleanExistingNonWhatsAppContacts()}
                    >
                      {waVerifying ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="mr-1.5 h-3.5 w-3.5 text-emerald-500" />
                      )}
                      Clean Non-WhatsApp CRM Contacts
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-muted-foreground hover:text-destructive"
                    disabled={bridgeBusy}
                    onClick={() => void handleDisconnectWa()}
                  >
                    <LogOut className="mr-1 h-3.5 w-3.5" />
                    Unlink
                  </Button>
                </div>

                {bridgeGroups.length > 0 && (
                  <div className="space-y-2 border-t border-emerald-500/20 pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="relative flex-1 min-w-[160px]">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <Input
                          value={groupSearch}
                          onChange={(e) => setGroupSearch(e.target.value)}
                          placeholder="Search groups..."
                          className="h-8 pl-8 text-base md:text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={() =>
                          setSelectedGroupIds(
                            selectedGroupIds.length === filteredGroups.length
                              ? []
                              : filteredGroups.map((g) => g.id),
                          )
                        }
                      >
                        {selectedGroupIds.length === filteredGroups.length
                          ? 'Clear All'
                          : 'Select All'}
                      </Button>
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 rounded-lg border border-border bg-background p-2">
                      {filteredGroups.map((g) => (
                        <label
                          key={g.id}
                          className="flex items-center justify-between gap-2 rounded px-1.5 py-1 text-xs cursor-pointer hover:bg-muted/50"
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
                          <Badge variant="secondary" className="text-[10px] shrink-0">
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
                      Load {selectedGroupIds.length || ''} Group Members
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: GOOGLE CONTACTS */}
        {tab === 'google' && (
          <div className="space-y-3 animate-in fade-in-50 duration-150">
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    1-Click Google Contacts Sync
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Sign in with Google to import up to 5,000 saved phone contacts
                    directly.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className={
                    googleClientId.trim()
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  }
                >
                  {googleClientId.trim() ? 'Client ID Saved' : 'Setup Needed'}
                </Badge>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-medium text-muted-foreground">
                  Google OAuth Web Client ID
                </label>
                <Input
                  value={googleClientId}
                  onChange={(e) => setGoogleClientId(e.target.value)}
                  placeholder="1234567890-abcdefg.apps.googleusercontent.com"
                  className="h-9 text-base md:text-xs font-mono"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={googleSyncing}
                  onClick={() => void handleGoogleSync()}
                >
                  {googleSyncing && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  Sign in with Google &amp; Sync
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowGoogleGuide((v) => !v)}
                >
                  <HelpCircle className="mr-1.5 h-3.5 w-3.5" />
                  How to get Client ID
                  {showGoogleGuide ? (
                    <ChevronUp className="ml-1 h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="ml-1 h-3.5 w-3.5" />
                  )}
                </Button>
              </div>

              <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOtherContacts}
                  onChange={(e) => setIncludeOtherContacts(e.target.checked)}
                />
                Also include Gmail &ldquo;Other Contacts&rdquo; (people you emailed)
              </label>

              {googleError && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
                  <p className="font-semibold text-amber-800 dark:text-amber-300">
                    {googleError}
                  </p>
                  {googleError.includes('403') && (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href="https://console.cloud.google.com/auth/audience"
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                          <ExternalLink className="mr-1 h-3 w-3" />
                          Open Audience → Add Test User
                        </Button>
                      </a>
                      <span className="text-[11px] text-muted-foreground">
                        Add your Gmail under <strong>Test users</strong> (works
                        immediately with zero Google app review).
                      </span>
                    </div>
                  )}
                </div>
              )}

              {showGoogleGuide && (
                <div className="rounded-lg border border-border bg-muted/30 p-3.5 space-y-2.5 text-xs">
                  <p className="font-semibold text-foreground">
                    Free 2-Minute Google Client ID Setup (Zero Verification Needed for Your Team):
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5 text-muted-foreground">
                    <li>
                      Enable <strong>Google People API</strong> in Google Cloud Console:{' '}
                      <a
                        href="https://console.cloud.google.com/apis/library/people.googleapis.com"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-primary underline"
                      >
                        Open People API <ExternalLink className="h-3 w-3" />
                      </a>
                    </li>
                    <li>
                      Add your Gmail(s) under <strong>Audience → Test users</strong> (fixes{' '}
                      <code>Error 403: access_denied</code> for up to 100 team emails):{' '}
                      <a
                        href="https://console.cloud.google.com/auth/audience"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-primary underline"
                      >
                        Open Audience / Test Users <ExternalLink className="h-3 w-3" />
                      </a>
                    </li>
                    <li>
                      Create an <strong>OAuth Client ID (Web application)</strong>:{' '}
                      <a
                        href="https://console.cloud.google.com/apis/credentials"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-primary underline"
                      >
                        Open Credentials <ExternalLink className="h-3 w-3" />
                      </a>
                    </li>
                    <li className="space-y-1">
                      <span>
                        Under <strong>Authorized JavaScript origins</strong>, add your
                        CRM URL:
                      </span>
                      <div className="flex items-center gap-2 mt-1">
                        <code className="rounded border border-border bg-background px-2 py-1 text-[11px] font-mono text-foreground">
                          {currentOrigin}
                        </code>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2 text-[11px]"
                          onClick={() => void copyText('origin', currentOrigin)}
                        >
                          {copiedKey === 'origin' ? (
                            <Check className="mr-1 h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="mr-1 h-3 w-3" />
                          )}
                          Copy Origin
                        </Button>
                      </div>
                    </li>
                    <li>
                      Copy the <code>*.apps.googleusercontent.com</code> Client ID and
                      paste it above (saved automatically).
                    </li>
                  </ol>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
                <span className="text-muted-foreground">
                  Prefer zero setup? Export <strong>Google CSV</strong> or{' '}
                  <strong>vCard (.vcf)</strong> from Google Contacts and upload it here.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://contacts.google.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs">
                      <ExternalLink className="mr-1 h-3 w-3" />
                      contacts.google.com
                    </Button>
                  </a>
                  <label className="cursor-pointer">
                    <span className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted">
                      <Upload className="mr-1 h-3 w-3" />
                      Upload Google .csv / .vcf
                    </span>
                    <input
                      type="file"
                      accept=".csv,.vcf,text/csv,text/vcard"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleFile(file);
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: B2B LEAD FINDER (GOOGLE MAPS, OPENSTREETMAP, JUSTDIAL/SULEKHA, WEBSITE) */}
        {tab === 'leads' && (
          <div className="space-y-3 animate-in fade-in-50 duration-150">
            <div className="rounded-xl border border-border bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    B2B Business Lead Discovery
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Search businesses by keyword &amp; city via OpenStreetMap (Free,
                    Zero Key), Google Maps Places API, or extract numbers from any
                    website/directory.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'smart_free' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('smart_free')}
                >
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  Smart Free (OSM + Web)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'openstreetmap' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('openstreetmap')}
                >
                  <Globe className="mr-1.5 h-3.5 w-3.5" />
                  OpenStreetMap (Free)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'linkedin_b2b' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('linkedin_b2b')}
                >
                  <Users className="mr-1.5 h-3.5 w-3.5" />
                  LinkedIn &amp; B2B (Free)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'google_places' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('google_places')}
                >
                  <MapPin className="mr-1.5 h-3.5 w-3.5" />
                  Google Maps (60/search)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'web_search' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('web_search')}
                >
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  AI Web &amp; Directory Search
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={leadSource === 'website_extract' ? 'default' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setLeadSource('website_extract')}
                >
                  <Globe className="mr-1.5 h-3.5 w-3.5" />
                  Website &amp; Page Extractor
                </Button>
              </div>

              {leadSource !== 'website_extract' ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-medium text-muted-foreground mr-1">
                      Presets:
                    </span>
                    {[
                      'Travel Agency',
                      'Tour Operator',
                      'Hotel',
                      'Visa Consultant',
                      'Clinic',
                      'Real Estate',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLeadKeyword(preset)}
                        className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-[10px] text-foreground hover:bg-primary/10 hover:border-primary/40"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        Business Keyword
                      </label>
                      <Input
                        value={leadKeyword}
                        onChange={(e) => setLeadKeyword(e.target.value)}
                        placeholder="e.g. Travel Agency, Hotel, Clinic"
                        className="h-9 text-base md:text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                        City / Location
                      </label>
                      <Input
                        value={leadCity}
                        onChange={(e) => setLeadCity(e.target.value)}
                        placeholder="e.g. New Delhi, Mumbai, Dubai"
                        className="h-9 text-base md:text-xs"
                      />
                    </div>
                  </div>

                    {/* Pro Lead Filters */}
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/20 p-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mr-1">
                        Filters:
                      </span>
                      <select
                        value={leadSeniority}
                        onChange={(e) => setLeadSeniority(e.target.value)}
                        className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
                      >
                        <option value="">Any Role / Seniority</option>
                        <option value="Founder CEO">Founder / CEO</option>
                        <option value="Director">Director / VP</option>
                        <option value="Manager">Manager</option>
                        <option value="Sales">Sales / BD</option>
                        <option value="Consultant">Consultant / Agent</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setFilterRequirePhone((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequirePhone
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequirePhone ? '✓ ' : ''}Has Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRequireEmail((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequireEmail
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequireEmail ? '✓ ' : ''}Has Email
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRequireWebsite((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequireWebsite
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequireWebsite ? '✓ ' : ''}Has Website
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFilterMinRating((v) => (v === '4.0' ? 'any' : '4.0'))
                        }
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterMinRating === '4.0'
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterMinRating === '4.0' ? '✓ ' : ''}4.0+ ★
                      </button>
                    </div>

                    {/* Connected LinkedIn & Google Maps Live Sync Hub */}
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Connected LinkedIn &amp; Google Maps Live Sync (Like WhatsApp QR)
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Pair <code>scripts/flyongo-lead-extension</code> once with your Sync Token, then log into LinkedIn or Google Maps in Chrome and click <strong>Push Directly to CRM</strong>.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {syncToken && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                navigator.clipboard.writeText(syncToken);
                                toast.success('Lead Sync Token copied! Paste it in the Chrome Extension.');
                              }}
                            >
                              <Copy className="mr-1 h-3 w-3" /> Copy Sync Token
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 text-[11px]"
                            disabled={syncChecking}
                            onClick={() => void fetchLeadSyncStatus()}
                          >
                            {syncChecking ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="mr-1 h-3 w-3" />
                            )}
                            Check Synced ({syncedBatches.length})
                          </Button>
                        </div>
                      </div>

                      {syncedBatches.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {syncedBatches.map((batch) => (
                            <div
                              key={batch.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-background px-2.5 py-1.5 text-xs"
                            >
                              <span className="truncate font-medium text-foreground">
                                {batch.query_label || batch.source} · {batch.leads.length} leads
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-[11px]"
                                onClick={() => void handleLoadSyncedBatch(batch)}
                              >
                                Load into CRM →
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                  {leadSource === 'linkedin_b2b' && (
                    <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
                      <p className="text-xs font-semibold text-foreground">
                        Zero-API LinkedIn &amp; B2B Decision Maker Launcher
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Click &quot;Find Leads&quot; below for automatic zero-key B2B enrichment, or open LinkedIn/Directories directly in your browser (uses your own session — zero API keys!), copy results (`Ctrl+A`, `Ctrl+C`), and click <strong>Paste Copied Results</strong>.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> LinkedIn People
                          </Button>
                        </a>
                        <a
                          href={`https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> LinkedIn Companies
                          </Button>
                        </a>
                        <a
                          href={`https://www.google.com/maps/search/${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' in '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> Google Maps (Free)
                          </Button>
                        </a>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-[11px]"
                          onClick={async () => {
                            try {
                              const clip = await navigator.clipboard.readText();
                              if (!clip.trim()) {
                                toast.error('Clipboard is empty. Copy leads from LinkedIn or Maps first.');
                                return;
                              }
                              setRawText(clip);
                              setTab('group');
                              toast.success('Imported copied leads into Smart Parser!');
                            } catch {
                              setTab('group');
                              toast.info('Switched to Group / Bulk tab — press Ctrl+V to paste.');
                            }
                          }}
                        >
                          Paste Copied Results →
                        </Button>
                      </div>
                    </div>
                  )}

                  {leadSource === 'google_places' && (
                    <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-medium text-muted-foreground">
                          Google Places API Key
                        </label>
                        <button
                          type="button"
                          className="text-[11px] text-primary underline"
                          onClick={() => setShowPlacesGuide((v) => !v)}
                        >
                          {showPlacesGuide ? 'Hide Setup Guide' : 'How to get API Key'}
                        </button>
                      </div>
                      <Input
                        type="password"
                        value={placesApiKey}
                        onChange={(e) => setPlacesApiKey(e.target.value)}
                        placeholder="AIzaSy... (saved in browser)"
                        className="h-9 text-base md:text-xs font-mono"
                      />
                      {showPlacesGuide && (
                        <ol className="list-decimal list-inside space-y-1 text-[11px] text-muted-foreground pt-1">
                          <li>
                            Enable <strong>Places API (New)</strong> (<code>places.googleapis.com</code>) in{' '}
                            <a
                              href="https://console.cloud.google.com/apis/library/places.googleapis.com"
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary underline"
                            >
                              Google Cloud Console
                            </a>{' '}
                            and ensure Billing is linked ($200/mo free credit).
                          </li>
                          <li>
                            Create an <strong>API Key</strong> under{' '}
                            <a
                              href="https://console.cloud.google.com/apis/credentials"
                              target="_blank"
                              rel="noreferrer"
                              className="text-primary underline"
                            >
                              Credentials
                            </a>{' '}
                            (set Application restriction to <em>None</em> or IP-unrestricted
                            for Vercel server calls) and paste it above.
                          </li>
                        </ol>
                      )}
                    </div>
                  )}

                  {leadError && (
                    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-xs">
                      <p className="font-medium text-amber-800 dark:text-amber-300">
                        {leadError}
                      </p>
                      <div className="flex flex-wrap gap-2">
                          {/* Pro Lead Filters */}
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/20 p-2">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mr-1">
                        Filters:
                      </span>
                      <select
                        value={leadSeniority}
                        onChange={(e) => setLeadSeniority(e.target.value)}
                        className="h-7 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
                      >
                        <option value="">Any Role / Seniority</option>
                        <option value="Founder CEO">Founder / CEO</option>
                        <option value="Director">Director / VP</option>
                        <option value="Manager">Manager</option>
                        <option value="Sales">Sales / BD</option>
                        <option value="Consultant">Consultant / Agent</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setFilterRequirePhone((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequirePhone
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequirePhone ? '✓ ' : ''}Has Phone
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRequireEmail((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequireEmail
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequireEmail ? '✓ ' : ''}Has Email
                      </button>
                      <button
                        type="button"
                        onClick={() => setFilterRequireWebsite((v) => !v)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterRequireWebsite
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterRequireWebsite ? '✓ ' : ''}Has Website
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFilterMinRating((v) => (v === '4.0' ? 'any' : '4.0'))
                        }
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                          filterMinRating === '4.0'
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground'
                        }`}
                      >
                        {filterMinRating === '4.0' ? '✓ ' : ''}4.0+ ★
                      </button>
                    </div>

                    {/* Connected LinkedIn & Google Maps Live Sync Hub */}
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-foreground">
                            Connected LinkedIn &amp; Google Maps Live Sync (Like WhatsApp QR)
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Pair <code>scripts/flyongo-lead-extension</code> once with your Sync Token, then log into LinkedIn or Google Maps in Chrome and click <strong>Push Directly to CRM</strong>.
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {syncToken && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              onClick={() => {
                                navigator.clipboard.writeText(syncToken);
                                toast.success('Lead Sync Token copied! Paste it in the Chrome Extension.');
                              }}
                            >
                              <Copy className="mr-1 h-3 w-3" /> Copy Sync Token
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="h-7 text-[11px]"
                            disabled={syncChecking}
                            onClick={() => void fetchLeadSyncStatus()}
                          >
                            {syncChecking ? (
                              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                            ) : (
                              <RefreshCw className="mr-1 h-3 w-3" />
                            )}
                            Check Synced ({syncedBatches.length})
                          </Button>
                        </div>
                      </div>

                      {syncedBatches.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {syncedBatches.map((batch) => (
                            <div
                              key={batch.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-background px-2.5 py-1.5 text-xs"
                            >
                              <span className="truncate font-medium text-foreground">
                                {batch.query_label || batch.source} · {batch.leads.length} leads
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                className="h-7 text-[11px]"
                                onClick={() => void handleLoadSyncedBatch(batch)}
                              >
                                Load into CRM →
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                  {leadSource === 'linkedin_b2b' && (
                    <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-3">
                      <p className="text-xs font-semibold text-foreground">
                        Zero-API LinkedIn &amp; B2B Decision Maker Launcher
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Click &quot;Find Leads&quot; below for automatic zero-key B2B enrichment, or open LinkedIn/Directories directly in your browser (uses your own session — zero API keys!), copy results (`Ctrl+A`, `Ctrl+C`), and click <strong>Paste Copied Results</strong>.
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={`https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> LinkedIn People
                          </Button>
                        </a>
                        <a
                          href={`https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> LinkedIn Companies
                          </Button>
                        </a>
                        <a
                          href={`https://www.google.com/maps/search/${encodeURIComponent([leadKeyword || 'Travel Agency', leadCity].filter(Boolean).join(' in '))}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                            <ExternalLink className="mr-1 h-3 w-3" /> Google Maps (Free)
                          </Button>
                        </a>
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-[11px]"
                          onClick={async () => {
                            try {
                              const clip = await navigator.clipboard.readText();
                              if (!clip.trim()) {
                                toast.error('Clipboard is empty. Copy leads from LinkedIn or Maps first.');
                                return;
                              }
                              setRawText(clip);
                              setTab('group');
                              toast.success('Imported copied leads into Smart Parser!');
                            } catch {
                              setTab('group');
                              toast.info('Switched to Group / Bulk tab — press Ctrl+V to paste.');
                            }
                          }}
                        >
                          Paste Copied Results →
                        </Button>
                      </div>
                    </div>
                  )}

                  {leadSource === 'google_places' && (
                          <a
                            href="https://console.cloud.google.com/apis/library/places.googleapis.com"
                            target="_blank"
                            rel="noreferrer"
                          >
                            <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                              <ExternalLink className="mr-1 h-3 w-3" />
                              Enable Places API (New)
                            </Button>
                          </a>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          className="h-7 text-[11px]"
                          onClick={() => {
                            setLeadSource('smart_free');
                            setLeadError(null);
                          }}
                        >
                          Switch to Smart Free (OSM + Web)
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={leadSearching}
                      onClick={() => void handleLeadSearch()}
                    >
                      {leadSearching ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Search className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      Find Leads with Phone Numbers
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-medium text-muted-foreground">
                      Extract Phone &amp; WhatsApp Numbers from Public Website URL
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="https://example-travel-agency.com/contact"
                        className="h-9 flex-1 min-w-[200px] text-base md:text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={leadSearching}
                        onClick={() => void handleLeadSearch()}
                      >
                        {leadSearching ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Globe className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        Extract Contacts
                      </Button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                    <p className="text-[11px] font-medium text-foreground">
                      Built-In Deep Contact Extractor (Zero Extension Needed)
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      Paste any business website, directory page, or Google Maps search URL above. The CRM automatically extracts <code>tel:</code>, <code>wa.me/</code>, JSON-LD business numbers, and crawls <code>/contact</code> pages — no browser extension required.
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <a
                        href={`https://www.google.com/maps/search/${encodeURIComponent(
                          [leadKeyword || 'Travel Agency', leadCity || 'Delhi'].join(' in '),
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                          <ExternalLink className="mr-1 h-3 w-3" />
                          Google Maps
                        </Button>
                      </a>
                      <a
                        href={`https://www.justdial.com/${encodeURIComponent(
                          (leadCity || 'Delhi').replace(/\s+/g, '-'),
                        )}/${encodeURIComponent(
                          (leadKeyword || 'Travel-Agents').replace(/\s+/g, '-'),
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                          <ExternalLink className="mr-1 h-3 w-3" />
                          Justdial
                        </Button>
                      </a>
                      <a
                        href={`https://www.sulekha.com/${encodeURIComponent(
                          (leadKeyword || 'travel-agents').toLowerCase().replace(/\s+/g, '-'),
                        )}/${encodeURIComponent(
                          (leadCity || 'delhi').toLowerCase().replace(/\s+/g, '-'),
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                          <ExternalLink className="mr-1 h-3 w-3" />
                          Sulekha
                        </Button>
                      </a>
                      <a
                        href={`https://dir.indiamart.com/search.mp?ss=${encodeURIComponent(
                          [leadKeyword || 'Travel Agents', leadCity || 'Delhi'].join(' '),
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]">
                          <ExternalLink className="mr-1 h-3 w-3" />
                          IndiaMART
                        </Button>
                      </a>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        onClick={() => setTab('group')}
                      >
                        Paste Copied Results &rarr;
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground border-t border-border pt-2">
                      <strong className="text-foreground">Chrome Extension Included:</strong>{' '}
                      Load <code>scripts/flyongo-lead-extension</code> in{' '}
                      <code>chrome://extensions</code> (Developer mode) to 1-click extract
                      visible leads from Google Maps, Justdial, Sulekha, or IndiaMART!
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3 & 4: GROUP / BULK / VCARD / PHONE PICKER */}
        {(tab === 'vcf' || tab === 'group') && (
          <div className="space-y-3 animate-in fade-in-50 duration-150">
            {tab === 'vcf' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 p-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    Direct Phone Contact Picker (Android Chrome)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {pickerSupported
                      ? 'Tap to pick contacts directly from your phone address book — no API key needed.'
                      : 'Available on Chrome for Android. On iPhone or desktop, export a .vcf file below.'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={pickerSupported ? 'default' : 'outline'}
                  onClick={() => void handleDevicePicker()}
                >
                  <Smartphone className="mr-1.5 h-3.5 w-3.5" />
                  Pick from Phone
                </Button>
              </div>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleFile(file);
              }}
              className={`rounded-xl border-2 border-dashed p-5 text-center space-y-2 transition-colors ${
                dragActive
                  ? 'border-primary bg-primary/10'
                  : 'border-border bg-muted/20 hover:bg-muted/30'
              }`}
            >
              <Upload className="mx-auto h-6 w-6 text-primary" />
              <p className="text-xs font-medium text-foreground">
                {tab === 'vcf'
                  ? 'Drag & drop Android / iPhone / Google Contacts (.vcf)'
                  : 'Drag & drop WhatsApp Group Chat Export (.txt / .csv) or paste below'}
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
                  className="w-full rounded-lg border border-border bg-background p-2.5 text-base md:text-xs font-mono"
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

        {/* Shared Target List, Auto-Tag & Default Country Code */}
        <div className="grid gap-3 sm:grid-cols-3 border-t border-border pt-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Save to Contact List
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
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Auto-Tag (optional)
            </label>
            <Input
              value={defaultTag}
              onChange={(e) => setDefaultTag(e.target.value)}
              placeholder="e.g. WA-Group-Dubai"
              className="h-9 text-base md:text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Default Country Code
            </label>
            <select
              value={defaultCountryCode}
              onChange={(e) => {
                setDefaultCountryCode(e.target.value);
                if (typeof window !== 'undefined') {
                  window.localStorage.setItem('flyongo_default_cc', e.target.value);
                }
              }}
              className="h-9 w-full rounded-md border border-border bg-muted px-2.5 text-base md:text-xs text-foreground"
            >
              <option value="91">+91 (India)</option>
              <option value="971">+971 (UAE)</option>
              <option value="1">+1 (US / Canada)</option>
              <option value="44">+44 (UK)</option>
              <option value="65">+65 (Singapore)</option>
              <option value="61">+61 (Australia)</option>
              <option value="">None (E.164 only)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyWhatsAppNumbers}
              onChange={(e) => setOnlyWhatsAppNumbers(e.target.checked)}
            />
            <span className="font-medium text-foreground">
              Only import numbers registered on WhatsApp (auto-skip non-WhatsApp)
            </span>
          </label>
          <span className="text-[11px] text-muted-foreground">
            {bridgeStatus === 'connected'
              ? 'WA Verifier Active'
              : 'Link WhatsApp QR to auto-filter'}
          </span>
        </div>

        {waVerifySummary && (
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300">
            Verified: <strong>{waVerifySummary.verified}</strong> active on WhatsApp ·{' '}
            <strong>{waVerifySummary.removed}</strong> non-WhatsApp removed
          </div>
        )}

        {parsed && (
          <div className="rounded-xl border border-border bg-muted/20 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                Ready: {parsed.rows.length} unique contacts
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                  disabled={waVerifying}
                  onClick={() => void handleVerifyParsedOnWhatsApp()}
                >
                  {waVerifying ? (
                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  ) : (
                    <ShieldCheck className="mr-1 h-3 w-3" />
                  )}
                  Verify WhatsApp
                </Button>
                <Badge variant="outline" className="text-[10px]">
                  {parsed.format}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px]"
                  onClick={() =>
                    downloadCsv(
                      `flyongo-leads-${new Date().toISOString().slice(0, 10)}.csv`,
                      ['Name', 'Phone', 'Email', 'Company', 'Tags'],
                      parsed.rows.map((r) => [
                        r.name,
                        r.phone,
                        r.email,
                        r.company,
                        r.tagNames.join('; '),
                      ]),
                    )
                  }
                >
                  <Download className="mr-1 h-3 w-3" />
                  CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => setParsed(null)}
                >
                  Clear
                </Button>
              </div>
            </div>
            <div className="max-h-36 overflow-y-auto divide-y divide-border/60 rounded-lg border border-border bg-background text-xs">
              {parsed.rows.slice(0, 25).map((r, i) => (
                <div
                  key={`${r.phone}-${i}`}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                >
                  <span className="font-medium text-foreground truncate max-w-[45%]">
                    {r.name}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-muted-foreground">
                      {r.phone}
                    </span>
                    <button
                      type="button"
                      aria-label="Remove contact"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setParsed((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.filter((_, idx) => idx !== i),
                              }
                            : null,
                        )
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {importing && importProgress && (
          <div className="space-y-1.5 rounded-xl border border-primary/30 bg-primary/5 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">
                {importProgress.label}
              </span>
              <span className="font-mono text-muted-foreground">
                {importProgress.total > 0
                  ? `${Math.round((importProgress.done / importProgress.total) * 100)}%`
                  : '…'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{
                  width: `${
                    importProgress.total > 0
                      ? Math.min(
                          100,
                          Math.round((importProgress.done / importProgress.total) * 100),
                        )
                      : 15
                  }%`,
                }}
              />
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
