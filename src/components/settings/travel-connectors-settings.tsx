'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Plane,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  TravelConnectorCategory,
  TravelConnectorProvider,
  TravelConnectorPublic,
} from '@/lib/travel/types';

const PROVIDER_LABELS: Record<TravelConnectorProvider, string> = {
  amadeus: 'Amadeus Self-Service Flights',
  duffel: 'Duffel Flights API',
  travelogy: 'Travelogy B2B Flight API',
  custom_rest: 'Custom REST Flight API',
  razorpay: 'Razorpay Payment Links',
  stripe: 'Stripe Checkout Links',
  bank_upi: 'Bank Account / UPI (Screenshot Verification)',
  custom_payment: 'Custom Payment Link / Webhook',
};

export function TravelConnectorsSettings() {
  const t = useTranslations('TravelConnectors');
  const { accountId } = useAuth();
  const canEdit = useCan('edit-settings');

  const [connectors, setConnectors] = useState<TravelConnectorPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [testingId, setTestingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [category, setCategory] =
    useState<TravelConnectorCategory>('flight_api');
  const [provider, setProvider] = useState<TravelConnectorProvider>('amadeus');
  const [name, setName] = useState('');
  const [isDefault, setIsDefault] = useState(true);
  const [environment, setEnvironment] = useState<'test' | 'live'>('test');
  const [currency, setCurrency] = useState('INR');
  const [markupPercent, setMarkupPercent] = useState('0');
  const [markupFixed, setMarkupFixed] = useState('0');
  const [fareTier, setFareTier] = useState<'regular' | 'net' | 'both'>('both');
  const [priority, setPriority] = useState('100');
  const [customUrl, setCustomUrl] = useState('');
  const [searchMethod, setSearchMethod] = useState<'GET' | 'POST'>('GET');
  const [responsePath, setResponsePath] = useState('offers');
  const [templatePaymentUrl, setTemplatePaymentUrl] = useState('');

  // Travelogy-specific config (Client 2.0 Air + legacy)
  const [travelogyBaseUrl, setTravelogyBaseUrl] = useState('');
  const [travelogyAuthMode, setTravelogyAuthMode] = useState<
    'client_2_0_air' | 'token_handshake' | 'bearer' | 'api_key_header'
  >('client_2_0_air');
  const [travelogyAuthEndpoint, setTravelogyAuthEndpoint] =
    useState('/Authenticate');
  const [travelogySearchEndpoint, setTravelogySearchEndpoint] =
    useState('/Air_Search');
  const [travelogyIpAddress, setTravelogyIpAddress] = useState('');
  const [travelogyImeiNumber, setTravelogyImeiNumber] = useState('');
  const [travelogyRequestIdRef, setTravelogyRequestIdRef] = useState('');
  const [travelogySearchUrl, setTravelogySearchUrl] = useState('');
  const [travelogyFareRuleUrl, setTravelogyFareRuleUrl] = useState('');
  const [travelogyRepriceUrl, setTravelogyRepriceUrl] = useState('');
  const [travelogyTicketingUrl, setTravelogyTicketingUrl] = useState('');
  const [travelogyReprintUrl, setTravelogyReprintUrl] = useState('');
  const [travelogySsrUrl, setTravelogySsrUrl] = useState('');
  const [travelogySeatMapUrl, setTravelogySeatMapUrl] = useState('');
  const [travelogyInventoryType, setTravelogyInventoryType] = useState('0');
  const [travelogySrCitizen, setTravelogySrCitizen] = useState(false);
  const [travelogyStudentFare, setTravelogyStudentFare] = useState(false);
  const [travelogyDefenceFare, setTravelogyDefenceFare] = useState(false);
  const [travelogyAutoReprice, setTravelogyAutoReprice] = useState(true);

  // Flight provider guardrails (Amadeus / Duffel / Custom REST)
  const [maxOffers, setMaxOffers] = useState('8');
  const [timeoutMs, setTimeoutMs] = useState('15000');
  const [nonStopOnly, setNonStopOnly] = useState(false);
  const [officeId, setOfficeId] = useState('');

  // Bank / UPI config
  const [upiId, setUpiId] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [bankInstructions, setBankInstructions] = useState('');

  // Secrets — always blank when opening edit unless replacing
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [bearerToken, setBearerToken] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/travel/connectors', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load connectors');
      setConnectors(data.connectors ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = (cat: TravelConnectorCategory) => {
    setEditingId(null);
    setCategory(cat);
    setProvider(cat === 'flight_api' ? 'travelogy' : 'bank_upi');
    setName('');
    setIsDefault(true);
    setEnvironment('test');
    setCurrency('INR');
    setMarkupPercent('0');
    setMarkupFixed('0');
    setFareTier('both');
    setPriority('100');
    setCustomUrl('');
    setSearchMethod('GET');
    setResponsePath('offers');
    setTemplatePaymentUrl('');
    setTravelogyBaseUrl(
      'https://api.travelogy.online/Flight/AirAPIService.svc/JSONService',
    );
    setTravelogyAuthMode('client_2_0_air');
    setTravelogyAuthEndpoint('/Authenticate');
    setTravelogySearchEndpoint('/Air_Search');
    setTravelogyIpAddress('');
    setTravelogyImeiNumber('');
    setTravelogyRequestIdRef('');
    setTravelogySearchUrl('');
    setTravelogyFareRuleUrl('');
    setTravelogyRepriceUrl('');
    setTravelogyTicketingUrl('');
    setTravelogyReprintUrl('');
    setTravelogySsrUrl('');
    setTravelogySeatMapUrl('');
    setTravelogyInventoryType('0');
    setTravelogySrCitizen(false);
    setTravelogyStudentFare(false);
    setTravelogyDefenceFare(false);
    setTravelogyAutoReprice(true);
    setMaxOffers('8');
    setTimeoutMs('15000');
    setNonStopOnly(false);
    setOfficeId('');
    setUpiId('');
    setPayeeName('');
    setBankName('');
    setAccountNumber('');
    setIfscCode('');
    setBankInstructions('');
    setApiKey('');
    setApiSecret('');
    setBearerToken('');
    setWebhookSecret('');
    setUsername('');
    setPassword('');
    setModalOpen(true);
  };

  const openEdit = (c: TravelConnectorPublic) => {
    setEditingId(c.id);
    setCategory(c.category);
    setProvider(c.provider);
    setName(c.name);
    setIsDefault(c.is_default);
    setEnvironment(c.config?.environment === 'live' ? 'live' : 'test');
    setCurrency(
      typeof c.config?.currency === 'string' ? c.config.currency : 'INR',
    );
    setMarkupPercent(String(c.config?.default_markup_percent ?? 0));
    setMarkupFixed(String(c.config?.fixed_markup_amount ?? 0));
    setFareTier(
      c.config?.fare_tier === 'regular' || c.config?.fare_tier === 'net'
        ? c.config.fare_tier
        : 'both',
    );
    setPriority(String(c.config?.priority ?? 100));
    setCustomUrl(
      typeof c.config?.flight_search_url === 'string'
        ? c.config.flight_search_url
        : typeof c.config?.payment_link_url === 'string'
          ? c.config.payment_link_url
          : '',
    );
    setSearchMethod(c.config?.search_method === 'POST' ? 'POST' : 'GET');
    setResponsePath(
      typeof c.config?.response_path === 'string'
        ? c.config.response_path
        : 'offers',
    );
    setTemplatePaymentUrl(
      typeof c.config?.template_payment_url === 'string'
        ? c.config.template_payment_url
        : '',
    );
    setTravelogyBaseUrl(
      typeof c.config?.base_url === 'string' ? c.config.base_url : '',
    );
    setTravelogyAuthMode(
      c.config?.auth_mode === 'token_handshake' ||
        c.config?.auth_mode === 'bearer' ||
        c.config?.auth_mode === 'api_key_header'
        ? c.config.auth_mode
        : 'client_2_0_air',
    );
    setTravelogyAuthEndpoint(
      typeof c.config?.auth_endpoint === 'string'
        ? c.config.auth_endpoint
        : '/Authenticate',
    );
    setTravelogySearchEndpoint(
      typeof c.config?.search_endpoint === 'string'
        ? c.config.search_endpoint
        : '/Air_Search',
    );
    setTravelogyIpAddress(
      typeof c.config?.ip_address === 'string' ? c.config.ip_address : '',
    );
    setTravelogyImeiNumber(
      typeof c.config?.imei_number === 'string' ? c.config.imei_number : '',
    );
    setTravelogyRequestIdRef(
      typeof c.config?.request_id_ref === 'string'
        ? c.config.request_id_ref
        : '',
    );
    setTravelogySearchUrl(
      typeof c.config?.search_url === 'string' ? c.config.search_url : '',
    );
    setTravelogyFareRuleUrl(
      typeof c.config?.fare_rule_url === 'string' ? c.config.fare_rule_url : '',
    );
    setTravelogyRepriceUrl(
      typeof c.config?.reprice_url === 'string' ? c.config.reprice_url : '',
    );
    setTravelogyTicketingUrl(
      typeof c.config?.ticketing_url === 'string' ? c.config.ticketing_url : '',
    );
    setTravelogyReprintUrl(
      typeof c.config?.reprint_url === 'string' ? c.config.reprint_url : '',
    );
    setTravelogySsrUrl(
      typeof c.config?.ssr_url === 'string' ? c.config.ssr_url : '',
    );
    setTravelogySeatMapUrl(
      typeof c.config?.seatmap_url === 'string' ? c.config.seatmap_url : '',
    );
    setTravelogyInventoryType(
      c.config?.inventory_type !== undefined
        ? String(c.config.inventory_type)
        : '0',
    );
    setTravelogySrCitizen(Boolean(c.config?.sr_citizen_search));
    setTravelogyStudentFare(Boolean(c.config?.student_fare_search));
    setTravelogyDefenceFare(Boolean(c.config?.defence_fare_search));
    setTravelogyAutoReprice(c.config?.auto_reprice !== false);
    setMaxOffers(
      c.config?.max_offers !== undefined ? String(c.config.max_offers) : '8',
    );
    setTimeoutMs(
      c.config?.timeout_ms !== undefined ? String(c.config.timeout_ms) : '15000',
    );
    setNonStopOnly(Boolean(c.config?.non_stop_only));
    setOfficeId(
      typeof c.config?.office_id === 'string' ? c.config.office_id : '',
    );
    setUpiId(typeof c.config?.upi_id === 'string' ? c.config.upi_id : '');
    setPayeeName(
      typeof c.config?.payee_name === 'string' ? c.config.payee_name : '',
    );
    setBankName(
      typeof c.config?.bank_name === 'string' ? c.config.bank_name : '',
    );
    setAccountNumber(
      typeof c.config?.account_number === 'string'
        ? c.config.account_number
        : '',
    );
    setIfscCode(
      typeof c.config?.ifsc_code === 'string' ? c.config.ifsc_code : '',
    );
    setBankInstructions(
      typeof c.config?.instructions === 'string' ? c.config.instructions : '',
    );
    setApiKey('');
    setApiSecret('');
    setBearerToken('');
    setWebhookSecret('');
    setUsername('');
    setPassword('');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error(t('nameRequired'));
      return;
    }
    setSaving(true);
    try {
      const config: Record<string, unknown> = {
        environment,
        currency: currency.trim().toUpperCase() || 'INR',
      };
      if (category === 'flight_api') {
        config.default_markup_percent = Number(markupPercent) || 0;
        config.fixed_markup_amount = Number(markupFixed) || 0;
        config.fare_tier = fareTier;
        config.priority = Number(priority) || 100;
        config.max_offers = Math.max(1, Math.min(30, Number(maxOffers) || 8));
        config.timeout_ms = Math.max(3000, Math.min(45000, Number(timeoutMs) || 15000));
        if (nonStopOnly) config.non_stop_only = true;
        if (officeId.trim()) config.office_id = officeId.trim().toUpperCase();
        if (provider === 'travelogy') {
          config.base_url = travelogyBaseUrl.trim();
          config.auth_mode = travelogyAuthMode;
          config.auth_endpoint = travelogyAuthEndpoint.trim();
          config.search_endpoint = travelogySearchEndpoint.trim();
          config.inventory_type = Number(travelogyInventoryType) || 0;
          config.sr_citizen_search = travelogySrCitizen;
          config.student_fare_search = travelogyStudentFare;
          config.defence_fare_search = travelogyDefenceFare;
          config.auto_reprice = travelogyAutoReprice;
          if (travelogyIpAddress.trim())
            config.ip_address = travelogyIpAddress.trim();
          if (travelogyImeiNumber.trim())
            config.imei_number = travelogyImeiNumber.trim();
          if (travelogyRequestIdRef.trim())
            config.request_id_ref = travelogyRequestIdRef.trim();
          if (travelogySearchUrl.trim())
            config.search_url = travelogySearchUrl.trim();
          if (travelogyFareRuleUrl.trim())
            config.fare_rule_url = travelogyFareRuleUrl.trim();
          if (travelogyRepriceUrl.trim())
            config.reprice_url = travelogyRepriceUrl.trim();
          if (travelogyTicketingUrl.trim())
            config.ticketing_url = travelogyTicketingUrl.trim();
          if (travelogyReprintUrl.trim())
            config.reprint_url = travelogyReprintUrl.trim();
          if (travelogySsrUrl.trim()) config.ssr_url = travelogySsrUrl.trim();
          if (travelogySeatMapUrl.trim())
            config.seatmap_url = travelogySeatMapUrl.trim();
          if (responsePath.trim()) config.response_path = responsePath.trim();
        } else if (provider === 'custom_rest') {
          config.flight_search_url = customUrl.trim();
          config.search_method = searchMethod;
          config.response_path = responsePath.trim() || 'offers';
        }
      } else if (provider === 'bank_upi') {
        config.upi_id = upiId.trim();
        config.payee_name = payeeName.trim();
        config.bank_name = bankName.trim();
        config.account_number = accountNumber.trim();
        config.ifsc_code = ifscCode.trim().toUpperCase();
        config.instructions = bankInstructions.trim();
      } else if (provider === 'custom_payment') {
        if (customUrl.trim()) config.payment_link_url = customUrl.trim();
        if (templatePaymentUrl.trim()) {
          config.template_payment_url = templatePaymentUrl.trim();
        }
      }

      const secrets: Record<string, string> = {};
      if (apiKey.trim()) secrets.api_key = apiKey.trim();
      if (apiSecret.trim()) secrets.api_secret = apiSecret.trim();
      if (bearerToken.trim()) secrets.bearer_token = bearerToken.trim();
      if (webhookSecret.trim()) secrets.webhook_secret = webhookSecret.trim();
      if (username.trim()) secrets.username = username.trim();
      if (password.trim()) secrets.password = password.trim();

      const res = await fetch(
        editingId
          ? `/api/travel/connectors/${editingId}`
          : '/api/travel/connectors',
        {
          method: editingId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(editingId ? {} : { category, provider }),
            name: name.trim(),
            is_default: isDefault,
            config,
            ...(Object.keys(secrets).length > 0 ? { secrets } : {}),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      toast.success(editingId ? t('updated') : t('created'));
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await fetch(`/api/travel/connectors/${id}/test`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(data.message || t('testOk'));
      } else {
        toast.error(data.message || t('testFailed'));
      }
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('testFailed'));
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleActive = async (c: TravelConnectorPublic, next: boolean) => {
    try {
      const res = await fetch(`/api/travel/connectors/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/travel/connectors/${id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      toast.success(t('deleted'));
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const copyWebhookUrl = (c: TravelConnectorPublic) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/api/travel/payments/webhook/${c.provider}?connector_id=${c.id}`;
    void navigator.clipboard.writeText(url);
    toast.success(t('webhookCopied'));
  };

  const flightConnectors = connectors.filter((c) => c.category === 'flight_api');
  const paymentConnectors = connectors.filter(
    (c) => c.category === 'payment_gateway',
  );

  const renderCard = (c: TravelConnectorPublic) => (
    <Card
      key={c.id}
      className="border-border bg-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-foreground">{c.name}</span>
          <Badge variant="outline" className="text-[11px]">
            {PROVIDER_LABELS[c.provider]}
          </Badge>
          {c.is_default && c.is_active && (
            <Badge className="bg-primary/15 text-primary text-[11px]">
              {t('defaultBadge')}
            </Badge>
          )}
          {c.last_test_status === 'ok' && (
            <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t('verified')}
            </span>
          )}
          {c.last_test_status === 'error' && (
            <span
              className="inline-flex items-center gap-1 text-xs text-rose-400"
              title={c.last_test_error ?? undefined}
            >
              <XCircle className="h-3.5 w-3.5" />
              {t('failed')}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {c.provider === 'bank_upi'
            ? [
                typeof c.config?.upi_id === 'string' && c.config.upi_id
                  ? `UPI: ${c.config.upi_id}`
                  : null,
                typeof c.config?.account_number === 'string' && c.config.account_number
                  ? `A/C: ${c.config.account_number}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ') || t('noSecretsSaved')
            : c.has_secrets
              ? `${t('encryptedSecrets')}: ${c.configured_secret_keys.join(', ')}`
              : t('noSecretsSaved')}
          {c.category === 'flight_api' &&
            typeof c.config?.fare_tier === 'string' &&
            ` · Tier: ${c.config.fare_tier}`}
          {c.category === 'flight_api' &&
            Number(c.config?.default_markup_percent ?? 0) > 0 &&
            ` · +${c.config.default_markup_percent}% markup`}
        </p>
        {c.category === 'payment_gateway' && c.provider !== 'bank_upi' && (
          <button
            type="button"
            onClick={() => copyWebhookUrl(c)}
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <Copy className="h-3 w-3" />
            {t('copyWebhookUrl')}
          </button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <Switch
          checked={c.is_active}
          disabled={!canEdit}
          onCheckedChange={(v) => void handleToggleActive(c, v)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canEdit || testingId === c.id}
          onClick={() => void handleTest(c.id)}
        >
          {testingId === c.id ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
          )}
          {t('testButton')}
        </Button>
        {canEdit && (
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openEdit(c)}
            >
              {t('editButton')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => void handleDelete(c.id)}
            >
              <Trash2 className="h-4 w-4 text-muted-foreground" />
            </Button>
          </>
        )}
      </div>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-primary" />
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {t('title')}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('description')}
            </p>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          {t('loading')}
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plane className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-foreground">
                  {t('flightSectionTitle')}
                </h3>
              </div>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openCreate('flight_api')}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  {t('addFlightConnector')}
                </Button>
              )}
            </div>

            <Card className="border-border bg-gradient-to-r from-sky-500/5 via-card to-emerald-500/5 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-foreground">
                  Two-Layer Flight API &amp; 7-Stage Booking Flow
                </p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <Badge variant="outline">
                    Layer 1 Regular:{' '}
                    {
                      flightConnectors.filter(
                        (c) =>
                          c.is_active &&
                          (c.config?.fare_tier === 'regular' ||
                            c.config?.fare_tier === 'both' ||
                            !c.config?.fare_tier),
                      ).length
                    }{' '}
                    active
                  </Badge>
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
                    Layer 2 Nett:{' '}
                    {
                      flightConnectors.filter(
                        (c) =>
                          c.is_active &&
                          (c.config?.fare_tier === 'net' ||
                            c.config?.fare_tier === 'both' ||
                            !c.config?.fare_tier),
                      ).length
                    }{' '}
                    active
                  </Badge>
                </div>
              </div>
              <div className="grid gap-1.5 sm:grid-cols-7 text-[11px]">
                {[
                  ['1. Regular Search', 'Normal fare + Platform Fee (₹599/199 Dom, ₹799 Intl)'],
                  ['2. Deal Fare Nett', 'Click "Negotiate for Flyongo Deal Fare" for all Nett APIs'],
                  ['3. FareRule & Reprice', 'Live Air_FareRule + Air_Reprice fare lock'],
                  ['4. SSR & SeatMap', 'Meals, baggage & free/paid seat map'],
                  ['5. Quote & Pay', 'WhatsApp quote + Razorpay / Stripe / UPI proof'],
                  ['6. Air_Ticketing', 'Issue PNR & e-ticket after verified payment'],
                  ['7. Reprint & Alerts', 'Air_Reprint voucher + T-24h check-in alert'],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    className="rounded-md border border-border/70 bg-background/70 p-2"
                  >
                    <p className="font-semibold text-foreground">{title}</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                      {desc}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
            {flightConnectors.length === 0 ? (
              <Card className="border-dashed border-border bg-card/50 p-5 text-sm text-muted-foreground">
                {t('noFlightConnectors')}
              </Card>
            ) : (
              <div className="space-y-2.5">{flightConnectors.map(renderCard)}</div>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-foreground">
                  {t('paymentSectionTitle')}
                </h3>
              </div>
              {canEdit && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openCreate('payment_gateway')}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  {t('addPaymentConnector')}
                </Button>
              )}
            </div>
            {paymentConnectors.length === 0 ? (
              <Card className="border-dashed border-border bg-card/50 p-5 text-sm text-muted-foreground">
                {t('noPaymentConnectors')}
              </Card>
            ) : (
              <div className="space-y-2.5">
                {paymentConnectors.map(renderCard)}
              </div>
            )}
          </section>
        </>
      )}

      {accountId && (
        <p className="text-xs text-muted-foreground">
          {t('accountScopeNote', { accountId })}
        </p>
      )}

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? t('modalEditTitle') : t('modalAddTitle')}
            </DialogTitle>
            <DialogDescription>{t('modalDescription')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            {!editingId && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t('providerLabel')}
                </label>
                <select
                  value={provider}
                  onChange={(e) =>
                    setProvider(e.target.value as TravelConnectorProvider)
                  }
                  className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
                >
                  {category === 'flight_api' ? (
                    <>
                      <option value="travelogy">{PROVIDER_LABELS.travelogy}</option>
                      <option value="amadeus">{PROVIDER_LABELS.amadeus}</option>
                      <option value="duffel">{PROVIDER_LABELS.duffel}</option>
                      <option value="custom_rest">
                        {PROVIDER_LABELS.custom_rest}
                      </option>
                    </>
                  ) : (
                    <>
                      <option value="bank_upi">{PROVIDER_LABELS.bank_upi}</option>
                      <option value="razorpay">{PROVIDER_LABELS.razorpay}</option>
                      <option value="stripe">{PROVIDER_LABELS.stripe}</option>
                      <option value="custom_payment">
                        {PROVIDER_LABELS.custom_payment}
                      </option>
                    </>
                  )}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                {t('nameLabel')}
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  provider === 'travelogy'
                    ? 'Travelogy B2B Net'
                    : provider === 'amadeus'
                      ? 'Amadeus Production'
                      : provider === 'duffel'
                        ? 'Duffel Flights'
                        : provider === 'custom_rest'
                          ? 'Custom Flight API'
                          : provider === 'bank_upi'
                            ? 'Flyongo Bank / UPI'
                            : provider === 'razorpay'
                              ? 'Razorpay Primary'
                              : provider === 'stripe'
                                ? 'Stripe Primary'
                                : 'Custom Payment Gateway'
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t('environmentLabel')}
                </label>
                <select
                  value={environment}
                  onChange={(e) =>
                    setEnvironment(e.target.value as 'test' | 'live')
                  }
                  className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
                >
                  <option value="test">Test / Sandbox</option>
                  <option value="live">Live / Production</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t('currencyLabel')}
                </label>
                <Input
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                  placeholder="INR"
                />
              </div>
            </div>

            {category === 'flight_api' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t('fareTierLabel')}
                  </label>
                  <select
                    value={fareTier}
                    onChange={(e) =>
                      setFareTier(e.target.value as 'regular' | 'net' | 'both')
                    }
                    className="w-full rounded-md border border-border bg-muted px-3 py-2 text-sm text-foreground"
                  >
                    <option value="both">{t('fareTierBoth')}</option>
                    <option value="regular">{t('fareTierRegular')}</option>
                    <option value="net">{t('fareTierNet')}</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t('priorityLabel')}
                  </label>
                  <Input
                    type="number"
                    min={1}
                    value={priority}
                    onChange={(e) => setPriority(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t('markupLabel')}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="0.5"
                    value={markupPercent}
                    onChange={(e) => setMarkupPercent(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    {t('markupFixedLabel')}
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={markupFixed}
                    onChange={(e) => setMarkupFixed(e.target.value)}
                  />
                </div>
              </div>
            )}

            {provider === 'travelogy' && (
              <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-foreground">
                    Travelogy Client 2.0 Air Configuration
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-[11px]"
                    onClick={() => {
                      const base =
                        'https://api.travelogy.online/Flight/AirAPIService.svc/JSONService';
                      setTravelogyBaseUrl(base);
                      setTravelogyAuthMode('client_2_0_air');
                      setTravelogySearchUrl(`${base}/Air_Search`);
                      setTravelogyFareRuleUrl(`${base}/Air_FareRule`);
                      setTravelogyRepriceUrl(`${base}/Air_Reprice`);
                      setTravelogyTicketingUrl(`${base}/Air_Ticketing`);
                      setTravelogyReprintUrl(`${base}/Air_Reprint`);
                      setTravelogySsrUrl(`${base}/Air_GetSSR`);
                      setTravelogySeatMapUrl(`${base}/Air_GetSeatMap`);
                    }}
                  >
                    Fill Production HTTPS URLs
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      API Protocol
                    </label>
                    <select
                      value={travelogyAuthMode}
                      onChange={(e) =>
                        setTravelogyAuthMode(
                          e.target.value as
                            | 'client_2_0_air'
                            | 'token_handshake'
                            | 'bearer'
                            | 'api_key_header',
                        )
                      }
                      className="w-full rounded-md border border-border bg-muted px-2 py-1.5 text-xs"
                    >
                      <option value="client_2_0_air">
                        Client 2.0 Air (Auth_Header)
                      </option>
                      <option value="token_handshake">
                        Legacy Token Handshake
                      </option>
                      <option value="bearer">Bearer Token</option>
                      <option value="api_key_header">API Key Header</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      IP_Address
                    </label>
                    <Input
                      value={travelogyIpAddress}
                      onChange={(e) => setTravelogyIpAddress(e.target.value)}
                      placeholder="e.g. 103.xx.xx.xx"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      IMEI_Number
                    </label>
                    <Input
                      value={travelogyImeiNumber}
                      onChange={(e) => setTravelogyImeiNumber(e.target.value)}
                      placeholder="Supplied IMEI_Number"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Request_Id Reference
                    </label>
                    <Input
                      value={travelogyRequestIdRef}
                      onChange={(e) => setTravelogyRequestIdRef(e.target.value)}
                      placeholder="Reference prefix (fresh ID generated per call)"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {t('travelogyBaseUrlLabel')}
                    </label>
                    <Input
                      value={travelogyBaseUrl}
                      onChange={(e) => setTravelogyBaseUrl(e.target.value)}
                      placeholder="https://api.travelogy.online/Flight/AirAPIService.svc/JSONService"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Search_Url (/Air_Search)
                    </label>
                    <Input
                      value={travelogySearchUrl}
                      onChange={(e) => setTravelogySearchUrl(e.target.value)}
                      placeholder="https://.../Air_Search"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      fareRule_Url (/Air_FareRule)
                    </label>
                    <Input
                      value={travelogyFareRuleUrl}
                      onChange={(e) => setTravelogyFareRuleUrl(e.target.value)}
                      placeholder="https://.../Air_FareRule"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      FareQuote_Url (/Air_Reprice)
                    </label>
                    <Input
                      value={travelogyRepriceUrl}
                      onChange={(e) => setTravelogyRepriceUrl(e.target.value)}
                      placeholder="https://.../Air_Reprice"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      AirTicketing_Url (/Air_Ticketing)
                    </label>
                    <Input
                      value={travelogyTicketingUrl}
                      onChange={(e) => setTravelogyTicketingUrl(e.target.value)}
                      placeholder="https://.../Air_Ticketing"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      AirReprint_Url (/Air_Reprint)
                    </label>
                    <Input
                      value={travelogyReprintUrl}
                      onChange={(e) => setTravelogyReprintUrl(e.target.value)}
                      placeholder="https://.../Air_Reprint"
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      SSR_URL (/Air_GetSSR)
                    </label>
                    <Input
                      value={travelogySsrUrl}
                      onChange={(e) => setTravelogySsrUrl(e.target.value)}
                      placeholder="https://.../Air_GetSSR"
                      className="text-xs"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      SEATMAP_URL (/Air_GetSeatMap)
                    </label>
                    <Input
                      value={travelogySeatMapUrl}
                      onChange={(e) => setTravelogySeatMapUrl(e.target.value)}
                      placeholder="https://.../Air_GetSeatMap"
                      className="text-xs"
                    />
                  </div>
                </div>

                <div className="border-t border-border/60 pt-2.5 space-y-2">
                  <p className="text-[11px] font-semibold text-foreground">
                    Search Modifiers &amp; Deal Guardrails
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-muted-foreground">
                        InventoryType
                      </label>
                      <select
                        value={travelogyInventoryType}
                        onChange={(e) =>
                          setTravelogyInventoryType(e.target.value)
                        }
                        className="w-full rounded-md border border-border bg-muted px-2 py-1.5 text-xs"
                      >
                        <option value="0">0 · All (GDS + LCC)</option>
                        <option value="1">1 · GDS Only</option>
                        <option value="2">2 · LCC Only</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-muted-foreground">
                        Max Offers
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={30}
                        value={maxOffers}
                        onChange={(e) => setMaxOffers(e.target.value)}
                        className="text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-muted-foreground">
                        Timeout (ms)
                      </label>
                      <Input
                        type="number"
                        min={3000}
                        max={45000}
                        value={timeoutMs}
                        onChange={(e) => setTimeoutMs(e.target.value)}
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1 text-xs text-muted-foreground">
                    <label className="flex items-center gap-1.5">
                      <Switch
                        checked={travelogyAutoReprice}
                        onCheckedChange={setTravelogyAutoReprice}
                      />
                      Auto-Reprice before Quote
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch
                        checked={travelogySrCitizen}
                        onCheckedChange={setTravelogySrCitizen}
                      />
                      SrCitizen
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch
                        checked={travelogyStudentFare}
                        onCheckedChange={setTravelogyStudentFare}
                      />
                      Student Fare
                    </label>
                    <label className="flex items-center gap-1.5">
                      <Switch
                        checked={travelogyDefenceFare}
                        onCheckedChange={setTravelogyDefenceFare}
                      />
                      Defence Fare
                    </label>
                  </div>
                </div>
              </div>
            )}

            {category === 'flight_api' && provider !== 'travelogy' && (
              <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
                <p className="text-[11px] font-semibold text-foreground">
                  Search Guardrails ({PROVIDER_LABELS[provider]})
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Max Offers
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={30}
                      value={maxOffers}
                      onChange={(e) => setMaxOffers(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Timeout (ms)
                    </label>
                    <Input
                      type="number"
                      min={3000}
                      max={45000}
                      value={timeoutMs}
                      onChange={(e) => setTimeoutMs(e.target.value)}
                      className="text-xs"
                    />
                  </div>
                  {provider === 'amadeus' && (
                    <div>
                      <label className="mb-1 block text-[11px] text-muted-foreground">
                        Office ID / PCC (opt.)
                      </label>
                      <Input
                        value={officeId}
                        onChange={(e) => setOfficeId(e.target.value)}
                        placeholder="DEL1A0980"
                        className="text-xs"
                      />
                    </div>
                  )}
                </div>
                <label className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                  <Switch
                    checked={nonStopOnly}
                    onCheckedChange={setNonStopOnly}
                  />
                  Prefer Non-Stop Flights Only
                </label>
              </div>
            )}

            {provider === 'bank_upi' && (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {t('upiIdLabel')}
                    </label>
                    <Input
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="flyongo@icici"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {t('payeeNameLabel')}
                    </label>
                    <Input
                      value={payeeName}
                      onChange={(e) => setPayeeName(e.target.value)}
                      placeholder="Flyongo Travels Pvt Ltd"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {t('bankNameLabel')}
                    </label>
                    <Input
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="ICICI Bank, New Delhi"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      {t('ifscLabel')}
                    </label>
                    <Input
                      value={ifscCode}
                      onChange={(e) =>
                        setIfscCode(e.target.value.toUpperCase())
                      }
                      placeholder="ICIC0000123"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {t('accountNumberLabel')}
                  </label>
                  <Input
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="012345678901"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {t('bankInstructionsLabel')}
                  </label>
                  <Input
                    value={bankInstructions}
                    onChange={(e) => setBankInstructions(e.target.value)}
                    placeholder="Mention booking reference in remarks"
                  />
                </div>
              </div>
            )}

            {provider === 'custom_rest' && (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {t('customFlightUrlLabel')}
                  </label>
                  <Input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://api.supplier.com/flights/search"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Method
                    </label>
                    <select
                      value={searchMethod}
                      onChange={(e) =>
                        setSearchMethod(e.target.value as 'GET' | 'POST')
                      }
                      className="w-full rounded-md border border-border bg-muted px-2 py-1.5 text-sm"
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Offers JSON Path
                    </label>
                    <Input
                      value={responsePath}
                      onChange={(e) => setResponsePath(e.target.value)}
                      placeholder="offers"
                    />
                  </div>
                </div>
              </div>
            )}

            {provider === 'custom_payment' && (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {t('customPaymentApiLabel')}
                  </label>
                  <Input
                    value={customUrl}
                    onChange={(e) => setCustomUrl(e.target.value)}
                    placeholder="https://pay.yourdomain.com/api/create-link"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-muted-foreground">
                    {t('customPaymentTemplateLabel')}
                  </label>
                  <Input
                    value={templatePaymentUrl}
                    onChange={(e) => setTemplatePaymentUrl(e.target.value)}
                    placeholder="https://pay.yourdomain.com/?ref={{booking_ref}}&amount={{amount}}"
                  />
                </div>
              </div>
            )}

            {(provider === 'amadeus' ||
              provider === 'travelogy' ||
              provider === 'razorpay' ||
              provider === 'stripe' ||
              provider === 'custom_rest' ||
              provider === 'custom_payment') && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {provider === 'amadeus'
                    ? 'Amadeus Client ID / API Key'
                    : provider === 'travelogy'
                      ? 'Travelogy Client ID / API Key'
                      : provider === 'razorpay'
                        ? 'Razorpay Key ID'
                        : provider === 'stripe'
                          ? 'Stripe Secret Key (sk_...)'
                          : 'API Key'}
                </label>
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={editingId ? t('leaveBlankKeep') : ''}
                />
              </div>
            )}

            {(provider === 'amadeus' ||
              provider === 'travelogy' ||
              provider === 'razorpay') && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {provider === 'amadeus'
                    ? 'Amadeus Client Secret'
                    : provider === 'travelogy'
                      ? 'Travelogy API Secret'
                      : 'Razorpay Key Secret'}
                </label>
                <Input
                  type="password"
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  placeholder={editingId ? t('leaveBlankKeep') : ''}
                />
              </div>
            )}

            {provider === 'travelogy' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Travelogy UserId
                  </label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={editingId ? t('leaveBlankKeep') : ''}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Travelogy Password
                  </label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editingId ? t('leaveBlankKeep') : ''}
                  />
                </div>
              </div>
            )}

            {(provider === 'duffel' ||
              provider === 'travelogy' ||
              provider === 'custom_rest' ||
              provider === 'custom_payment') && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Bearer Token
                </label>
                <Input
                  type="password"
                  value={bearerToken}
                  onChange={(e) => setBearerToken(e.target.value)}
                  placeholder={editingId ? t('leaveBlankKeep') : ''}
                />
              </div>
            )}

            {category === 'payment_gateway' && provider !== 'bank_upi' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  {t('webhookSecretLabel')}
                </label>
                <Input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder={editingId ? t('leaveBlankKeep') : ''}
                />
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-sm text-foreground">
                {t('setDefaultLabel')}
              </span>
              <Switch checked={isDefault} onCheckedChange={setIsDefault} />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
