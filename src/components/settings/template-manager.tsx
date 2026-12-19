'use client';

import { LinkifyText } from '@/lib/inbox/linkify-text';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Plus,
  Trash2,
  Loader2,
  RefreshCw,
  AlertCircle,
  X,
  Pencil,
  RotateCcw,
  Upload,
  Sparkles,
  Globe,
  ShieldCheck,
  TrendingUp,
  Search,
  Eye,
  Copy,
  Send,
  Save,
  FlaskConical,
  CheckCircle2,
} from 'lucide-react';
import { TemplateWhatsappPreview } from './template-whatsapp-preview';
import { createClient } from '@/lib/supabase/client';
import {
  uploadAccountMedia,
  MEDIA_MAX_BYTES_BY_KIND,
} from '@/lib/storage/upload-media';
import {
  MEDIA_HEADER_SPECS,
  isMediaHeaderKind,
  type MediaHeaderKind,
} from '@/lib/whatsapp/media-header-types';
import { useAuth } from '@/hooks/use-auth';
import { fetchAccountTemplates } from '@/lib/settings/account-catalog';
import { canEditTemplateCategory } from '@/lib/whatsapp/template-category-edit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useTranslations } from 'next-intl';
import { Card, CardContent } from '@/components/ui/card';
import { SettingsPanelHead } from './settings-panel-head';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  MessageTemplate,
  TemplateButton,
  TemplateCarouselCard,
  TemplateSampleValues,
} from '@/types';
import { templateStatusConfig } from '@/lib/template-status';
import {
  extractVariableIndices,
  TEMPLATE_LIMITS,
} from '@/lib/whatsapp/template-validators';
import {
  auditTemplateDesign,
  type TemplateAiAssistResponse,
} from '@/lib/whatsapp/template-ai';
import { Switch } from '@/components/ui/switch';

const CATEGORIES = ['Marketing', 'Utility', 'Authentication'] as const;
type HeaderFormat = 'none' | 'text' | 'image' | 'video' | 'document';
const HEADER_FORMATS: HeaderFormat[] = ['none', 'text', 'image', 'video', 'document'];

const categoryColors: Record<string, string> = {
  Marketing: 'bg-purple-600/20 text-purple-400 border-purple-600/30',
  Utility: 'bg-blue-600/20 text-blue-400 border-blue-600/30',
  Authentication: 'bg-amber-600/20 text-amber-400 border-amber-600/30',
};

type TemplateFormat = NonNullable<MessageTemplate['template_format']>;

interface TemplateFormData {
  name: string;
  category: MessageTemplate['category'];
  template_format: TemplateFormat;
  language: string;
  header_format: HeaderFormat;
  header_content: string;
  header_media_url: string;
  header_sample: string;
  body_text: string;
  body_samples: string[];
  footer_text: string;
  buttons: TemplateButton[];
  carousel_cards: TemplateCarouselCard[];
  ttl_enabled: boolean;
  ttl_seconds: number;
}

const emptyForm: TemplateFormData = {
  name: '',
  category: 'Marketing',
  template_format: 'DEFAULT',
  language: 'en',
  header_format: 'none',
  header_content: '',
  header_media_url: '',
  header_sample: '',
  body_text: '',
  body_samples: [],
  footer_text: '',
  buttons: [],
  carousel_cards: [],
  ttl_enabled: false,
  ttl_seconds: 3600,
};

const COMMON_LANGUAGE_CODES = [
  'en',
  'en_IN',
  'hi',
  'ta',
  'te',
  'gu',
  'mr',
  'bn',
  'kn',
  'ml',
  'pa',
  'en_US',
  'en_GB',
  'es',
  'es_ES',
  'es_MX',
  'fr',
  'fr_FR',
  'de',
  'it',
  'pt_BR',
  'pt_PT',
  'nl',
  'pl',
  'ru',
  'tr',
  'lt',
];

const INDIA_TEMPLATE_PRESETS: Array<{
  label: string;
  form: Partial<TemplateFormData>;
}> = [
  {
    label: 'Flight Deal Alert (INR)',
    form: {
      name: 'flyongo_flight_deal_inr',
      category: 'Marketing',
      language: 'en',
      header_format: 'text',
      header_content: 'Special Airfare Alert for {{1}}',
      header_sample: 'Delhi-Dubai',
      body_text:
        'Namaste {{1}}, we noticed lower partner fares for {{2}} on Partner Airlines.\n\nEstimated Lowest Fare: *₹{{3}}* per adult (incl. taxes).\nReply below and our Travel Desk will lock the lowest net fare for you!',
      body_samples: ['Rahul', 'DEL → DXB', '19,450'],
      footer_text: 'FLYONGO Travel • Reply STOP to opt out',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Check Lowest Fare' },
        { type: 'URL', text: 'View Itinerary', url: 'https://flyongo.com' },
      ],
    },
  },
  {
    label: 'UPI Payment Receipt (Utility)',
    form: {
      name: 'flyongo_upi_receipt_v1',
      category: 'Utility',
      language: 'en',
      header_format: 'text',
      header_content: 'Booking Confirmed: {{1}}',
      header_sample: 'FLT-20261202',
      body_text:
        'Dear {{1}}, thank you! We have verified your payment of ₹{{2}} for booking ref {{3}} ({{4}}).\n\nYour e-ticket and GST invoice are being prepared by our Delhi Travel Desk.',
      body_samples: ['Priya Sharma', '24,800', 'FLT-20261202', 'DEL → BOM'],
      footer_text: 'FLYONGO Travel Desk Support',
      buttons: [{ type: 'QUICK_REPLY', text: 'Send GST Details' }],
    },
  },
  {
    label: 'Hinglish Holiday Offer',
    form: {
      name: 'flyongo_hinglish_holiday',
      category: 'Marketing',
      language: 'en',
      header_format: 'text',
      header_content: 'Holiday Package Savings Inside',
      body_text:
        'Namaste {{1}} ji!\n\nAapke pasandida destination *{{2}}* ke liye FLYONGO partner rates ab ₹{{3}} se shuru ho rahe hain.\nFlights + Hotel + Transfers ek hi jagah book karein.',
      body_samples: ['Amit', 'Dubai 4N/5D', '44,999'],
      footer_text: 'FLYONGO • Reply STOP to opt out',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Send Package Details' },
        { type: 'COPY_CODE', text: 'Copy Promo Code', example: 'FLYINR1500' },
      ],
    },
  },
];

const GENERAL_TEMPLATE_PRESETS: Array<{ label: string; form: Partial<TemplateFormData> }> = [
  {
    label: 'Special Offer',
    form: {
      name: 'special_offer_promo',
      category: 'Marketing',
      language: 'en',
      header_format: 'text',
      header_content: 'Exclusive Offer Inside',
      body_text:
        'Hi {{1}}, enjoy {{2}} on your next order with us! Valid till {{3}}. Tap below to claim.',
      footer_text: 'Reply STOP to opt out',
      buttons: [
        { type: 'URL', text: 'Claim Offer', url: 'https://example.com/{{1}}' },
        { type: 'QUICK_REPLY', text: 'Talk to Support' },
      ],
    },
  },
  {
    label: 'Payment Receipt (Utility)',
    form: {
      name: 'payment_receipt_utility',
      category: 'Utility',
      language: 'en',
      header_format: 'text',
      header_content: 'Payment Confirmed',
      body_text:
        'Thank you {{1}}! We received {{2}} for order {{3}}. Your confirmation is ready.',
      footer_text: 'Official Confirmation',
      buttons: [{ type: 'QUICK_REPLY', text: 'Download Invoice' }],
    },
  },
  {
    label: 'Appointment Reminder',
    form: {
      name: 'appointment_reminder',
      category: 'Utility',
      language: 'en',
      header_format: 'none',
      body_text:
        'Hi {{1}}, reminder for your scheduled appointment on {{2}} at {{3}}. Reply below if you need to reschedule.',
      footer_text: 'Reply STOP to opt out',
      buttons: [
        { type: 'QUICK_REPLY', text: 'Confirm' },
        { type: 'QUICK_REPLY', text: 'Reschedule' },
      ],
    },
  },
];

function emptyButton(type: TemplateButton['type']): TemplateButton {
  switch (type) {
    case 'QUICK_REPLY':
      return { type: 'QUICK_REPLY', text: '' };
    case 'URL':
      return { type: 'URL', text: '', url: '' };
    case 'PHONE_NUMBER':
      return { type: 'PHONE_NUMBER', text: '', phone_number: '' };
    case 'COPY_CODE':
      return { type: 'COPY_CODE', text: '', example: '' };
    case 'CATALOG':
      return { type: 'CATALOG', text: 'View catalog' };
    case 'FLOW':
      return { type: 'FLOW', text: 'Open Form', flow_action: 'navigate' };
  }
}

export function TemplateManager() {
  const t = useTranslations('Settings.templates');
  // Meta's category ids (stored as-is) → display label in the UI language.
  const categoryLabel = (category: string) =>
    t.has(`categoryLabels.${category}`) ? t(`categoryLabels.${category}`) : category;
  const supabase = createClient();
  const { user, accountId, loading: authLoading, businessType, enabledModules } = useAuth();
  const isTravelWorkspace = businessType === 'travel' || enabledModules.travel_desk;
  const activePresets = isTravelWorkspace ? INDIA_TEMPLATE_PRESETS : GENERAL_TEMPLATE_PRESETS;
  const [showAiOptions, setShowAiOptions] = useState(false);

  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState<TemplateFormData>(emptyForm);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'APPROVED' | 'DRAFT' | 'PENDING' | 'ATTENTION'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'Marketing' | 'Utility' | 'Authentication'>('ALL');
  const [previewTemplate, setPreviewTemplate] = useState<MessageTemplate | null>(null);
  const [testingTemplate, setTestingTemplate] = useState<MessageTemplate | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [testingBusy, setTestingBusy] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    validationError?: string | null;
    renderedPreview?: string;
    audit?: { overall_score: number; approval_probability: string };
    sentType?: string;
    messageId?: string;
  } | null>(null);
  // Non-null when the dialog is editing an existing row — switches the
  // submit handler from POST /submit to PATCH /[id] when meta_template_id
  // is set, or updates the local draft. Set to the template id to pre-fill from a row.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const editingTemplate = templates.find((template) => template.id === editingId);
  const formErrors = useMemo(() => {
    const errs: string[] = [];
    const name = form.name.trim();
    if (!name) errs.push('Template name is required.');
    else if (!/^[a-z0-9_]{1,512}$/.test(name)) errs.push('Template name must use lowercase letters, numbers, and underscores only.');
    if (!form.body_text.trim()) errs.push('Message body is required.');
    if (form.category === 'Authentication') errs.push('Authentication templates must be created in Meta Business Manager.');
    return errs;
  }, [form.name, form.body_text, form.category]);
  const isSubmittedEdit = editingId !== null && Boolean(editingTemplate?.meta_template_id);
  const categoryLocked =
    editingTemplate !== undefined && !canEditTemplateCategory(editingTemplate.status);
  // Template selected for the confirm-delete dialog. The destructive
  // action goes through this two-step so a slip on the trash icon
  // doesn't take the template off Meta as well as locally.
  const [templateToDelete, setTemplateToDelete] =
    useState<MessageTemplate | null>(null);
  // Header-media upload (image #230; video/document #562). Uploads to the
  // account-scoped chat-media bucket and stores the public URL in
  // header_media_url; the submit route turns that into a Meta
  // Resumable-Upload handle.
  const [uploadingHeader, setUploadingHeader] = useState(false);
  const headerFileRef = useRef<HTMLInputElement>(null);

  // AI Template Designer & Scorer state
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiStyle, setAiStyle] = useState<'normal' | 'poetic' | 'exciting' | 'funny'>('normal');
  const [aiOptimizeFor, setAiOptimizeFor] = useState<'click_rate' | 'reply_rate'>('click_rate');
  const [previousPrompts, setPreviousPrompts] = useState<Array<{ id: string; prompt: string; style: string; optimize_for: string }>>([]);
  const [showPrevPrompts, setShowPrevPrompts] = useState(false);
  const [aiIncludeSearch, setAiIncludeSearch] = useState(true);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiAssistResult, setAiAssistResult] =
    useState<TemplateAiAssistResponse | null>(null);

  const liveAudit = useMemo(
    () =>
      auditTemplateDesign({
        name: form.name,
        category: form.category,
        language: form.language,
        header_type: form.header_format === 'none' ? undefined : form.header_format,
        header_content: form.header_content,
        body_text: form.body_text,
        footer_text: form.footer_text,
        buttons: form.buttons,
      }),
    [
      form.name,
      form.category,
      form.language,
      form.header_format,
      form.header_content,
      form.body_text,
      form.footer_text,
      form.buttons,
    ],
  );

  // Body variable indices — `[1, 2, 3]` for "{{1}} {{2}} {{3}}". We
  // re-run the extractor on every render to keep the sample-value rows
  // in sync with what the user typed.
  const bodyVarCount = useMemo(
    () => extractVariableIndices(form.body_text).length,
    [form.body_text],
  );
  const headerVarCount = useMemo(
    () =>
      form.header_format === 'text'
        ? extractVariableIndices(form.header_content).length
        : 0,
    [form.header_format, form.header_content],
  );

  // Resize body_samples so it always has exactly bodyVarCount entries.
  // (We mutate via setForm in an effect so React owns the state.)
  useEffect(() => {
    setForm((prev) => {
      if (prev.body_samples.length === bodyVarCount) return prev;
      const next = prev.body_samples.slice(0, bodyVarCount);
      while (next.length < bodyVarCount) next.push('');
      return { ...prev, body_samples: next };
    });
  }, [bodyVarCount]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !accountId) {
      setLoading(false);
      return;
    }
    fetchTemplates(accountId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, accountId]);

  async function fetchTemplates(acctId: string) {
    try {
      setLoading(true);
      setTemplates(await fetchAccountTemplates(supabase, acctId));
    } catch (err) {
      console.error('Failed to fetch templates:', err);
      toast.error(t('toastLoadFailed'));
    } finally {
      setLoading(false);
    }
  }

  function buildSubmitPayload() {
    const sample_values: TemplateSampleValues = {};
    if (form.body_samples.some((v) => v.trim())) {
      sample_values.body = form.body_samples.map((v) => v.trim());
    }
    if (form.header_format === 'text' && form.header_sample.trim()) {
      sample_values.header = [form.header_sample.trim()];
    }

    return {
      name: form.name.trim(),
      category: form.category,
      template_format: form.template_format,
      language: form.language.trim() || 'en',
      header_type: form.header_format === 'none' ? undefined : form.header_format,
      header_content:
        form.header_format === 'text' ? form.header_content.trim() : undefined,
      header_media_url:
        form.header_format !== 'none' && form.header_format !== 'text'
          ? form.header_media_url.trim() || undefined
          : undefined,
      body_text: form.body_text.trim(),
      footer_text: form.footer_text.trim() || undefined,
      buttons: form.buttons.length > 0 ? form.buttons : undefined,
      carousel_cards:
        form.template_format === 'CAROUSEL' && form.carousel_cards.length > 0
          ? form.carousel_cards
          : undefined,
      ttl_seconds: form.ttl_enabled && form.ttl_seconds > 0 ? form.ttl_seconds : null,
      sample_values:
        Object.keys(sample_values).length > 0 ? sample_values : undefined,
      ai_review_score: (aiAssistResult?.audit ?? liveAudit).overall_score,
      ai_review_report: (aiAssistResult?.audit ?? liveAudit) as unknown as Record<
        string,
        unknown
      >,
    };
  }

  async function runAiAssist(mode: 'design' | 'score') {
    setAiBusy(true);
    try {
      const res = await fetch('/api/whatsapp/templates/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          prompt: aiPrompt.trim() || undefined,
          category: form.category,
          language: form.language || 'en',
          style: aiStyle,
          optimizeFor: aiOptimizeFor,
          includeSearch: aiIncludeSearch,
          template:
            mode === 'score'
              ? {
                  name: form.name,
                  category: form.category,
                  language: form.language,
                  header_type:
                    form.header_format === 'none' ? undefined : form.header_format,
                  header_content: form.header_content,
                  body_text: form.body_text,
                  footer_text: form.footer_text,
                  buttons: form.buttons,
                }
              : undefined,
        }),
      });
      const data = (await res.json()) as TemplateAiAssistResponse & { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? 'AI assist failed');
        return;
      }
      setAiAssistResult(data);
      if (mode === 'design' && data.proposal) {
        applyAiProposal(data.proposal);
        toast.success('AI designed & scored your Meta v26 template draft');
      } else {
        toast.success(
          `Template scored ${data.audit.overall_score}/100 (${data.audit.approval_probability} approval)`,
        );
      }
    } catch {
      toast.error('Failed to contact AI template studio');
    } finally {
      setAiBusy(false);
    }
  }

  function applyAiProposal(proposal: NonNullable<TemplateAiAssistResponse['proposal']>) {
    setForm((prev) => ({
      ...prev,
      ...(editingId ? {} : { name: proposal.name, language: proposal.language }),
      ...(categoryLocked ? {} : { category: proposal.category }),
      header_format: proposal.header_type === 'text' ? 'text' : prev.header_format,
      header_content: proposal.header_content ?? '',
      header_sample: proposal.sample_values?.header?.[0] ?? '',
      body_text: proposal.body_text,
      body_samples: proposal.sample_values?.body ?? [],
      footer_text: proposal.footer_text ?? '',
      buttons: proposal.buttons ?? [],
    }));
  }

  function openEdit(template: MessageTemplate) {
    setEditingId(template.id);
    setAiAssistResult(null);
    setForm({
      name: template.name,
      category: template.category,
      template_format: template.template_format ?? 'DEFAULT',
      language: template.language || 'en',
      header_format: (template.header_type ?? 'none') as HeaderFormat,
      header_content: template.header_content ?? '',
      header_media_url: template.header_media_url ?? '',
      header_sample: template.sample_values?.header?.[0] ?? '',
      body_text: template.body_text,
      body_samples: template.sample_values?.body ?? [],
      footer_text: template.footer_text ?? '',
      buttons: template.buttons ?? [],
      carousel_cards: template.carousel_cards ?? [],
      ttl_enabled: typeof template.ttl_seconds === 'number' && template.ttl_seconds > 0,
      ttl_seconds: template.ttl_seconds ?? 3600,
    });
    setDialogOpen(true);
    void loadPreviousPrompts();
  }

  async function loadPreviousPrompts() {
    try {
      const res = await fetch('/api/whatsapp/templates/ai-assist');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.prompts)) {
        setPreviousPrompts(data.prompts);
      }
    } catch {
      // ignore
    }
  }

  function openTestTemplate(tpl: MessageTemplate) {
    setTestingTemplate(tpl);
    setTestResult(null);
  }

  async function runTemplateTest(mode: 'validate' | 'send') {
    if (!testingTemplate || testingBusy) return;
    setTestingBusy(true);
    try {
      const res = await fetch('/api/whatsapp/templates/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          test_phone: testPhone,
          status: testingTemplate.status,
          template: {
            name: testingTemplate.name,
            category: testingTemplate.category,
            language: testingTemplate.language || 'en_US',
            header_type: testingTemplate.header_type ?? undefined,
            header_content: testingTemplate.header_content ?? undefined,
            header_media_url: testingTemplate.header_media_url ?? undefined,
            body_text: testingTemplate.body_text,
            footer_text: testingTemplate.footer_text ?? undefined,
            buttons: testingTemplate.buttons ?? undefined,
            sample_values: testingTemplate.sample_values ?? undefined,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Template test failed');
        return;
      }
      setTestResult(data);
      if (mode === 'send') {
        toast.success(
          data.sentType === 'approved_template'
            ? 'Live approved template sent to WhatsApp!'
            : 'Draft preview sent to WhatsApp!',
        );
      } else {
        toast.success(data.ok ? 'Template validation passed!' : 'Template has validation issues');
      }
    } finally {
      setTestingBusy(false);
    }
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setDialogOpen(true);
    void loadPreviousPrompts();
  }

  function openClone(template: MessageTemplate) {
    setEditingId(null);
    setAiAssistResult(null);
    setForm({
      name: `${template.name}_copy`.slice(0, 60),
      category: template.category,
      template_format: template.template_format ?? 'DEFAULT',
      language: template.language || 'en_US',
      header_format: (template.header_type ?? 'none') as HeaderFormat,
      header_content: template.header_content ?? '',
      header_media_url: template.header_media_url ?? '',
      header_sample: template.sample_values?.header?.[0] ?? '',
      body_text: template.body_text,
      body_samples: template.sample_values?.body ?? [],
      footer_text: template.footer_text ?? '',
      buttons: template.buttons ?? [],
      carousel_cards: template.carousel_cards ?? [],
      ttl_enabled: typeof template.ttl_seconds === 'number' && template.ttl_seconds > 0,
      ttl_seconds: template.ttl_seconds ?? 3600,
    });
    setDialogOpen(true);
    void loadPreviousPrompts();
  }

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{
        name: string;
        category: MessageTemplate['category'];
        body: string;
        buttons?: string[];
      }>).detail;
      if (!detail) return;
      setEditingId(null);
      setAiAssistResult(null);
      setForm({
        ...emptyForm,
        name: detail.name,
        category: detail.category,
        body_text: detail.body,
        buttons: (detail.buttons ?? []).map((b) => ({ type: 'QUICK_REPLY', text: b })),
      });
      setDialogOpen(true);
      void loadPreviousPrompts();
    };
    window.addEventListener('flyongo:use-template-sample', handler);
    return () => window.removeEventListener('flyongo:use-template-sample', handler);
  }, []);

  async function handleSaveDraft() {
    if (savingDraft || submitting) return;
    try {
      setSavingDraft(true);
      const payload = buildSubmitPayload();
      const res = await fetch('/api/whatsapp/templates/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          id: editingId && !editingTemplate?.meta_template_id ? editingId : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save template draft');
      }
      if (accountId) await fetchTemplates(accountId);
      toast.success(data.updated ? 'Template draft updated!' : 'Template saved as draft!');
      setDialogOpen(false);
      setForm(emptyForm);
      setEditingId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save template draft');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleSubmit() {
    // AUTHENTICATION is blocked by the persistent banner + disabled
    // submit button; this is a defensive second line of defense.
    if (form.category === 'Authentication') return;
    if (formErrors.length > 0) {
      toast.error(formErrors[0]);
      return;
    }
    try {
      setSubmitting(true);
      const isEdit = isSubmittedEdit;
      const url = isEdit
        ? `/api/whatsapp/templates/${editingId}`
        : '/api/whatsapp/templates/submit';
      const res = await fetch(url, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildSubmitPayload()),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error || t(isEdit ? 'editFailedHttp' : 'submitFailedHttp', { status: res.status }),
        );
      }
      // Refresh first, then close — re-opening the dialog
      // immediately should not show a stale list.
      if (accountId) await fetchTemplates(accountId);
      toast.success(
        data.dry_run
          ? isEdit
            ? t('toastSaveEditDry')
            : t('toastSaveNewDry')
          : isEdit
            ? t('toastSubmitEditSuccess')
            : t('toastSubmitNewSuccess'),
      );
      setDialogOpen(false);
      setForm(emptyForm);
      setEditingId(null);
    } catch (err) {
      console.error('Submit error:', err);
      toast.error(err instanceof Error ? err.message : t('toastSubmitFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncFromMeta() {
    if (!user) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/whatsapp/templates/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || t('syncFailedHttp', { status: res.status }));
      }
      toast.success(
        t('toastSyncCount', { total: data.total }) +
          (data.inserted || data.updated
            ? t('toastSyncDetails', { inserted: data.inserted, updated: data.updated })
            : ''),
      );
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        const preview = data.errors.slice(0, 3).map(
          (e: { name: string; language: string; message: string }) =>
            `${e.name} (${e.language})`,
        );
        const suffix =
          data.errors.length > 3 ? t('syncMoreSuffix', { count: data.errors.length - 3 }) : '';
        toast.error(t('toastSyncFailed', { preview: preview.join(', ') + suffix }));
      }
      if (data.truncated) {
        // Use error (not warning) so the message survives long
        // enough to read — sonner's `warning` auto-dismisses on
        // the same short timer as `success`.
        toast.error(
          t('toastSyncTruncated'),
          { duration: 10000 },
        );
      }
      if (accountId) await fetchTemplates(accountId);
    } catch (err) {
      console.error('Template sync error:', err);
      toast.error(err instanceof Error ? err.message : t('toastSyncError'));
    } finally {
      setSyncing(false);
    }
  }

  async function confirmDelete() {
    const target = templateToDelete;
    if (!target || deletingId) return;
    setDeletingId(target.id);
    try {
      // Route handler scopes the Meta delete via hsm_id (so sibling
      // language variants survive) and falls through to remove the
      // local row. Local-only rows skip the Meta call.
      const res = await fetch(`/api/whatsapp/templates/${target.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || t('deleteFailedHttp', { status: res.status }));
      }
      toast.success(t('toastDeleteSuccess'));
      setTemplates((prev) => prev.filter((t) => t.id !== target.id));
      setTemplateToDelete(null);
    } catch (err) {
      console.error('Delete error:', err);
      toast.error(err instanceof Error ? err.message : t('toastDeleteError'));
    } finally {
      setDeletingId(null);
    }
  }

  // The patch type unions every field across button variants. The
  // conditional rendering below ensures only fields valid for the
  // current button's `type` reach this function, so the runtime
  // assertion + per-type spread preserves discriminated-union
  // invariants without forcing every call site to thread the type
  // through generics (which TS can't infer from a partial literal).
  type ButtonPatch = {
    text?: string;
    url?: string;
    phone_number?: string;
    example?: string;
    flow_id?: string;
    flow_name?: string;
  };
  function updateButton(index: number, patch: ButtonPatch) {
    setForm((prev) => {
      const current = prev.buttons[index];
      if (!current) return prev;
      const next = [...prev.buttons];
      // Per-variant spread keeps the discriminant pinned. Switch
      // exhaustiveness is enforced by TypeScript.
      switch (current.type) {
        case 'QUICK_REPLY':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
          };
          break;
        case 'URL':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.url !== undefined && { url: patch.url }),
            ...(patch.example !== undefined && { example: patch.example }),
          };
          break;
        case 'PHONE_NUMBER':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.phone_number !== undefined && {
              phone_number: patch.phone_number,
            }),
          };
          break;
        case 'COPY_CODE':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.example !== undefined && { example: patch.example }),
          };
          break;
        case 'CATALOG':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
          };
          break;
        case 'FLOW':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.flow_id !== undefined && { flow_id: patch.flow_id }),
            ...(patch.flow_name !== undefined && { flow_name: patch.flow_name }),
          };
          break;
      }
      return { ...prev, buttons: next };
    });
  }

  function changeButtonType(index: number, type: TemplateButton['type']) {
    setForm((prev) => {
      const next = [...prev.buttons];
      next[index] = emptyButton(type);
      return { ...prev, buttons: next };
    });
  }

  function removeButton(index: number) {
    setForm((prev) => ({
      ...prev,
      buttons: prev.buttons.filter((_, i) => i !== index),
    }));
  }

  function addButton() {
    if (form.buttons.length >= TEMPLATE_LIMITS.maxButtonsTotal) return;
    setForm((prev) => ({
      ...prev,
      buttons: [...prev.buttons, emptyButton('QUICK_REPLY')],
    }));
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const headerNeedsMedia =
    form.header_format !== 'none' && form.header_format !== 'text';
  const headerMediaKind: MediaHeaderKind | null = isMediaHeaderKind(
    form.header_format,
  )
    ? form.header_format
    : null;

  // Per-kind copy for the file picker. Kept as explicit key maps (not
  // `t(\`upload${kind}\`)`) so the catalogue scanner can see every key.
  const uploadLabelKey = {
    image: 'uploadImage',
    video: 'uploadVideo',
    document: 'uploadDocument',
  } as const;
  const uploadHintKey = {
    image: 'uploadHint',
    video: 'uploadHintVideo',
    document: 'uploadHintDocument',
  } as const;
  const invalidTypeKey = {
    image: 'toastInvalidImage',
    video: 'toastInvalidVideo',
    document: 'toastInvalidDocument',
  } as const;

  async function handleHeaderMediaFile(file: File, kind: MediaHeaderKind) {
    if (!MEDIA_HEADER_SPECS[kind].mimeTypes.includes(file.type)) {
      toast.error(t(invalidTypeKey[kind]));
      return;
    }
    // The upload lands in the chat-media bucket, whose 16 MB ceiling is
    // below Meta's 100 MB document cap — so this is the bucket-side
    // limit, not Meta's. A larger document can still be pasted as a link.
    const maxBytes = MEDIA_MAX_BYTES_BY_KIND[kind];
    if (file.size > maxBytes) {
      toast.error(
        t('toastMediaTooLarge', {
          size: (file.size / 1024 / 1024).toFixed(1),
          max: Math.round(maxBytes / 1024 / 1024),
        }),
      );
      return;
    }
    setUploadingHeader(true);
    try {
      const { publicUrl } = await uploadAccountMedia('chat-media', file);
      setForm((f) => ({ ...f, header_media_url: publicUrl }));
      toast.success(t('toastUploadSuccess'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastUploadFailed'));
    } finally {
      setUploadingHeader(false);
    }
  }

  return (
    <section className="animate-in fade-in-50 space-y-4 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              onClick={handleSyncFromMeta}
              disabled={syncing}
              title={t('syncTitle')}
            >
              <RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? t('syncing') : t('syncFromMeta')}
            </Button>
            <Button onClick={openCreate}>
              <Plus className="size-4" />
              {t('newTemplate')}
            </Button>
          </div>
        }
      />

      {templates.length > 0 && (
        <div className="space-y-3 rounded-xl border border-border bg-card/60 p-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'ALL', label: `All (${templates.length})` },
                {
                  id: 'APPROVED',
                  label: `Approved (${templates.filter((x) => x.status === 'APPROVED').length})`,
                },
                {
                  id: 'DRAFT',
                  label: `Drafts (${templates.filter((x) => !x.status || x.status === 'DRAFT').length})`,
                },
                {
                  id: 'PENDING',
                  label: `Pending (${templates.filter((x) => x.status === 'PENDING' || x.status === 'IN_APPEAL').length})`,
                },
                {
                  id: 'ATTENTION',
                  label: `Rejected / Paused (${templates.filter((x) => x.status === 'REJECTED' || x.status === 'PAUSED' || x.status === 'DISABLED').length})`,
                },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={statusFilter === tab.id ? 'default' : 'ghost'}
                className="h-7 text-xs"
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search templates by name, copy, or language…"
                className="h-8 bg-background pl-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(['ALL', 'Marketing', 'Utility', 'Authentication'] as const).map((cat) => (
                <Button
                  key={cat}
                  type="button"
                  size="sm"
                  variant={categoryFilter === cat ? 'secondary' : 'outline'}
                  className="h-8 text-xs"
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat === 'ALL' ? 'All Categories' : categoryLabel(cat)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}

      {templates.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <p className="text-muted-foreground text-sm">{t('noTemplates')}</p>
            <p className="text-muted-foreground text-xs mt-1">
              {t('createFirst')}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {templates
            .filter((template) => {
              const st = template.status || 'DRAFT';
              if (statusFilter === 'APPROVED' && st !== 'APPROVED') return false;
              if (statusFilter === 'DRAFT' && st !== 'DRAFT') return false;
              if (statusFilter === 'PENDING' && st !== 'PENDING' && st !== 'IN_APPEAL') return false;
              if (
                statusFilter === 'ATTENTION' &&
                st !== 'REJECTED' &&
                st !== 'PAUSED' &&
                st !== 'DISABLED'
              ) {
                return false;
              }
              if (categoryFilter !== 'ALL' && template.category !== categoryFilter) return false;
              if (searchQuery.trim()) {
                const q = searchQuery.trim().toLowerCase();
                const hay = `${template.name} ${template.body_text} ${template.language || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
              }
              return true;
            })
            .map((template) => {
            const error = [template.rejection_reason, template.submission_error]
              .map(value => value?.trim()).find(value => value && value.toUpperCase() !== 'NONE');
            const header = template.header_type?.toUpperCase();
            const statusKey = template.status || 'DRAFT';
            const status = templateStatusConfig[statusKey];
            return (
              <Card key={template.id} className="hover:border-primary/30">
                <CardContent className="flex flex-col justify-between gap-3 pt-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-medium text-foreground">{template.name}</h3>
                      <Badge
                        className={`text-xs border ${categoryColors[template.category] || ''}`}
                      >
                        {categoryLabel(template.category)}
                      </Badge>
                      <Badge className={`text-xs border ${status.classes}`}>
                        {status.label}
                      </Badge>
                      {header && header !== 'NONE' && <Badge variant="outline">{header}</Badge>}
                      {template.language && (
                        <span className="text-xs text-muted-foreground uppercase">
                          {template.language}
                        </span>
                      )}
                      {template.template_format && template.template_format !== 'DEFAULT' && (
                        <Badge variant="outline" className="text-[10px]">
                          {template.template_format.replace(/_/g, ' ')}
                        </Badge>
                      )}
                      {template.quality_score && (
                        <span
                          className={`text-[10px] uppercase font-medium ${
                            template.quality_score === 'GREEN'
                              ? 'text-emerald-400'
                              : template.quality_score === 'YELLOW'
                                ? 'text-yellow-400'
                                : 'text-red-400'
                          }`}
                          title={t('qualityScoreTitle')}
                        >
                          {template.quality_score}
                        </span>
                      )}
                      {typeof template.ai_review_score === 'number' && (
                        <Badge variant="outline" className="text-[10px]">
                          AI {template.ai_review_score}/100
                        </Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2">
                      <LinkifyText text={template.body_text} isAgent={false} />
                    </p>
                    {template.footer_text && (
                      <p className="text-xs text-muted-foreground italic">
                        {template.footer_text}
                      </p>
                    )}
                    {error && (
                      <div className="flex items-start gap-1.5 text-xs text-red-400 bg-red-950/20 border border-red-900/40 rounded px-2 py-1.5">
                        <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
                        <span>
                          {error}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border/60 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setPreviewTemplate(template)}
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Eye className="mr-1 size-3.5" />
                        Preview
                      </Button>
                      {(statusKey === 'APPROVED' || statusKey === 'DRAFT') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(template)}
                          title={t('editTitle')}
                          aria-label={t('editLabel')}
                          className="h-7 px-2 text-xs text-muted-foreground hover:bg-primary/10 hover:text-primary"
                        >
                          <Pencil className="mr-1 size-3.5" />
                          {statusKey === 'DRAFT' ? 'Edit Draft' : t('edit')}
                        </Button>
                      )}
                      {(statusKey === 'REJECTED' || statusKey === 'PAUSED') && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEdit(template)}
                          title={t('resubmitTitle')}
                          aria-label={t('resubmitLabel')}
                          className="h-7 px-2 text-xs text-muted-foreground hover:bg-primary/10 hover:text-primary"
                        >
                          <RotateCcw className="mr-1 size-3.5" />
                          {t('resubmit')}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openClone(template)}
                        title="Clone as Draft"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="mr-1 size-3.5" />
                        Clone
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openTestTemplate(template)}
                        title="Test Template & Send Preview"
                        className="h-7 px-2 text-xs text-muted-foreground hover:text-primary"
                      >
                        <FlaskConical className="mr-1 size-3.5" />
                        Test
                      </Button>
                      {statusKey === 'APPROVED' && (
                        <Link
                          href={`/broadcasts/new?template=${encodeURIComponent(template.id)}`}
                          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                        >
                          <Send className="size-3" />
                          Broadcast
                        </Link>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setTemplateToDelete(template)}
                      disabled={deletingId === template.id}
                      aria-label={
                        template.meta_template_id
                          ? t('deleteMetaLocallyAria')
                          : t('deleteLocallyAria')
                      }
                      title={
                        template.meta_template_id
                          ? t('deleteMetaLocallyTitle')
                          : t('deleteLocallyTitle')
                      }
                      className="text-muted-foreground hover:text-red-400 hover:bg-red-950/30 h-7 w-7"
                    >
                      {deletingId === template.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setEditingId(null);
            setForm(emptyForm);
          }
        }}
      >
        <DialogContent className="bg-popover border-border sm:max-w-5xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {isSubmittedEdit ? t('dialogEditTitle') : editingId ? 'Edit Template Draft' : t('dialogNewTitle')}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {isSubmittedEdit
                ? t('dialogEditDesc')
                : 'Design your WhatsApp template with live preview. Save as a local draft anytime or submit directly to Meta.'}
            </DialogDescription>
          </DialogHeader>

          {form.category === 'Authentication' && (
            <div className="flex items-start gap-2 rounded border border-amber-700/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-300">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <p>{t.rich('authWarning', { bold: (chunks) => <strong>{chunks}</strong> })}</p>
            </div>
          )}

          <div className="grid gap-6 py-2 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="space-y-4">
            {/* Sleek AI Template Studio & Meta v27.0 Scorer */}
            <div className="rounded-xl border border-border bg-card p-3.5 shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Sparkles className="size-4 text-primary" />
                  <span>AI Template Studio</span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <Badge
                    variant={
                      (aiAssistResult?.audit ?? liveAudit).overall_score >= 80
                        ? 'default'
                        : 'secondary'
                    }
                  >
                    Score {(aiAssistResult?.audit ?? liveAudit).overall_score}/100
                  </Badge>
                  <Badge variant="outline">
                    Read {(aiAssistResult?.audit ?? liveAudit).predicted_read_rate}
                  </Badge>
                  <Badge variant="outline">
                    Reply {(aiAssistResult?.audit ?? liveAudit).predicted_reply_rate}
                  </Badge>
                  <button
                    type="button"
                    onClick={() => setShowAiOptions((v) => !v)}
                    className="ml-1 rounded-md border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {showAiOptions ? 'Hide options' : 'Options'}
                  </button>
                </div>
              </div>

              {!editingId && (
                <div className="flex flex-wrap gap-1.5">
                  {activePresets.map((preset) => (
                    <Button
                      key={preset.label}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-6 px-2.5 text-[11px] rounded-full"
                      onClick={() =>
                        setForm((prev) => ({
                          ...emptyForm,
                          ...preset.form,
                          header_format:
                            (preset.form.header_format as HeaderFormat) ?? prev.header_format,
                        }))
                      }
                    >
                      {preset.label}
                    </Button>
                  ))}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder={
                    isTravelWorkspace
                      ? 'Describe your offer (e.g. Delhi-Dubai flight deal with quick reply CTA)'
                      : 'Describe your template goal (e.g. Festive discount offer with CTA button)'
                  }
                  className="bg-background border-border text-xs h-8 flex-1"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  {previousPrompts.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => setShowPrevPrompts((v) => !v)}
                    >
                      Previous prompts ({previousPrompts.length})
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-8 text-xs"
                    disabled={aiBusy}
                    onClick={() => void runAiAssist('design')}
                  >
                    {aiBusy ? (
                      <Loader2 className="size-3.5 animate-spin mr-1" />
                    ) : (
                      <Sparkles className="size-3.5 mr-1" />
                    )}
                    Design with AI
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    disabled={aiBusy || !form.body_text.trim()}
                    onClick={() => void runAiAssist('score')}
                  >
                    <TrendingUp className="size-3.5 mr-1" />
                    Score Draft
                  </Button>
                </div>
              </div>

              {showPrevPrompts && previousPrompts.length > 0 && (
                <div className="max-h-28 overflow-y-auto rounded border border-border bg-background/80 p-2 space-y-1">
                  {previousPrompts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setAiPrompt(p.prompt);
                        setAiStyle((p.style as typeof aiStyle) || 'normal');
                        setAiOptimizeFor((p.optimize_for as typeof aiOptimizeFor) || 'click_rate');
                        setShowPrevPrompts(false);
                      }}
                      className="block w-full truncate rounded px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      [{p.style}] {p.prompt}
                    </button>
                  ))}
                </div>
              )}

              {showAiOptions && (
                <div className="space-y-2.5 border-t border-border/60 pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-muted-foreground mr-1">Style:</span>
                      {(
                        [
                          { id: 'normal', label: 'Normal' },
                          { id: 'poetic', label: 'Poetic' },
                          { id: 'exciting', label: 'Exciting' },
                          { id: 'funny', label: 'Funny' },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setAiStyle(s.id)}
                          className={`rounded-full border px-2 py-0.5 transition ${
                            aiStyle === s.id
                              ? 'border-primary bg-primary/15 text-foreground font-medium'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      <span className="text-muted-foreground mr-1">Optimize:</span>
                      {(
                        [
                          { id: 'click_rate', label: 'Click Rate' },
                          { id: 'reply_rate', label: 'Reply Rate' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAiOptimizeFor(opt.id)}
                          className={`rounded-full border px-2 py-0.5 transition ${
                            aiOptimizeFor === opt.id
                              ? 'border-primary bg-primary/15 text-foreground font-medium'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <Switch
                      checked={aiIncludeSearch}
                      onCheckedChange={setAiIncludeSearch}
                    />
                    <Globe className="size-3.5" />
                    Enrich with Live Web Search points (SearXNG / Tavily / DuckDuckGo)
                  </label>
                </div>
              )}

              {((aiAssistResult?.audit ?? liveAudit).risks.length > 0 ||
                (aiAssistResult?.audit ?? liveAudit).india_tips.length > 0 ||
                (aiAssistResult?.search_insights?.length ?? 0) > 0 ||
                aiAssistResult?.proposal) && (
                <div className="space-y-2 border-t border-border/60 pt-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                    <ShieldCheck className="size-3.5 text-emerald-500" />
                    <span>
                      Approval:{' '}
                      <strong className="text-foreground">
                        {(aiAssistResult?.audit ?? liveAudit).approval_probability}
                      </strong>
                    </span>
                    <span>
                      Recommended Category:{' '}
                      <strong className="text-foreground">
                        {(aiAssistResult?.audit ?? liveAudit).category_recommendation}
                      </strong>
                    </span>
                  </div>

                  {(aiAssistResult?.audit ?? liveAudit).risks.map((risk, idx) => (
                    <p key={idx} className="text-rose-400">
                      • {risk}
                    </p>
                  ))}
                  {(aiAssistResult?.audit ?? liveAudit).india_tips
                    .slice(0, 2)
                    .map((tip, idx) => (
                      <p key={idx} className="text-muted-foreground">
                        • {tip}
                      </p>
                    ))}
                  {aiAssistResult?.search_insights &&
                    aiAssistResult.search_insights.length > 0 && (
                      <div className="rounded bg-muted/50 p-2 space-y-1">
                        <p className="font-medium text-foreground">
                          Search Points ({aiAssistResult.search_provider}):
                        </p>
                        {aiAssistResult.search_insights.slice(0, 3).map((s, idx) => (
                          <p key={idx} className="text-muted-foreground truncate">
                            • {s.title}: {s.snippet}
                          </p>
                        ))}
                      </div>
                    )}
                  {aiAssistResult?.proposal && (
                    <Button
                      type="button"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => applyAiProposal(aiAssistResult.proposal!)}
                    >
                      Apply AI Rewrite
                    </Button>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-muted-foreground">Template Setup Type (Meta v27.0)</Label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'DEFAULT', label: 'Default' },
                    { id: 'CATALOG', label: 'Catalog' },
                    { id: 'CALL_PERMISSION_REQUEST', label: 'Calling Permission' },
                    { id: 'CAROUSEL', label: 'Carousel (≤10)' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    disabled={editingId !== null}
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        template_format: fmt.id,
                        ...(fmt.id === 'CALL_PERMISSION_REQUEST' && !prev.body_text
                          ? {
                              body_text:
                                'Namaste {{1}}, may we call you on WhatsApp regarding your travel inquiry with FLYONGO?',
                            }
                          : {}),
                        ...(fmt.id === 'CAROUSEL' && prev.carousel_cards.length === 0
                          ? {
                              carousel_cards: [
                                {
                                  header_type: 'image',
                                  header_media_url: '',
                                  body_text: 'Dubai 4N/5D • From ₹44,999',
                                  buttons: [
                                    { type: 'URL', text: 'Book Now', url: 'https://flyongo.com' },
                                  ],
                                },
                              ],
                            }
                          : {}),
                      }))
                    }
                    className={`rounded-md border px-2.5 py-2 text-xs font-medium text-left transition ${
                      form.template_format === fmt.id
                        ? 'border-primary bg-primary/15 text-foreground'
                        : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
              {form.template_format === 'CAROUSEL' && (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-foreground">
                      Carousel Media Cards ({form.carousel_cards.length}/10)
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      disabled={form.carousel_cards.length >= 10}
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          carousel_cards: [
                            ...prev.carousel_cards,
                            {
                              header_type: 'image',
                              header_media_url: '',
                              body_text: '',
                              buttons: [{ type: 'QUICK_REPLY', text: 'Interested' }],
                            },
                          ],
                        }))
                      }
                    >
                      <Plus className="size-3 mr-1" /> Add Card
                    </Button>
                  </div>
                  {form.carousel_cards.map((card, cIdx) => (
                    <div key={cIdx} className="rounded border border-border bg-background/60 p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Card #{cIdx + 1}
                        </span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-6 text-muted-foreground hover:text-destructive"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              carousel_cards: prev.carousel_cards.filter((_, j) => j !== cIdx),
                            }))
                          }
                        >
                          <X className="size-3" />
                        </Button>
                      </div>
                      <Input
                        placeholder="Image URL (https://...)"
                        value={card.header_media_url ?? ''}
                        onChange={(e) =>
                          setForm((prev) => {
                            const cards = [...prev.carousel_cards];
                            cards[cIdx] = { ...cards[cIdx], header_media_url: e.target.value };
                            return { ...prev, carousel_cards: cards };
                          })
                        }
                        className="h-7 text-xs bg-muted border-border"
                      />
                      <Input
                        placeholder="Card caption (e.g. Goa Beach Package ₹18,999)"
                        value={card.body_text}
                        onChange={(e) =>
                          setForm((prev) => {
                            const cards = [...prev.carousel_cards];
                            cards[cIdx] = { ...cards[cIdx], body_text: e.target.value };
                            return { ...prev, carousel_cards: cards };
                          })
                        }
                        className="h-7 text-xs bg-muted border-border"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* AiSensy PREMIUM: Time-To-Live (TTL) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Time-To-Live (TTL)
                  </span>
                  <Badge className="bg-violet-600/15 text-violet-400 border-violet-500/30 text-[10px]">
                    PREMIUM
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Set Meta delivery expiry window so offline users do not receive outdated time-sensitive offers or OTPs.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {form.ttl_enabled && (
                  <select
                    className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                    value={form.ttl_seconds}
                    onChange={(e) => setForm((p) => ({ ...p, ttl_seconds: Number(e.target.value) }))}
                  >
                    <option value={900}>15 minutes</option>
                    <option value={3600}>1 hour</option>
                    <option value={21600}>6 hours</option>
                    <option value={86400}>24 hours</option>
                    <option value={259200}>3 days</option>
                  </select>
                )}
                <Switch
                  checked={form.ttl_enabled}
                  disabled={editingId !== null}
                  onCheckedChange={(v) => setForm((p) => ({ ...p, ttl_enabled: v }))}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-muted-foreground">{t('templateName')}</Label>
              <Input
                placeholder={t('namePlaceholder')}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={editingId !== null}
                className="bg-muted border-border text-foreground placeholder:text-muted-foreground disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <p className="text-[11px] text-muted-foreground">
                {editingId
                  ? t('nameFixed')
                  : t('nameHint')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('category')}</Label>
                <Select
                  value={form.category}
                  onValueChange={(val) =>
                    setForm({
                      ...form,
                      category: val as MessageTemplate['category'],
                    })
                  }
                  disabled={categoryLocked}
                >
                  <SelectTrigger className="w-full bg-muted border-border text-foreground">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-popover border-border">
                    {CATEGORIES.map((cat) => (
                      <SelectItem
                        key={cat}
                        value={cat}
                        className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                      >
                        {categoryLabel(cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {categoryLocked && (
                  <p className="text-[11px] text-muted-foreground">
                    {t('categoryFixed')}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-muted-foreground">{t('language')}</Label>
                <Input
                  list="template-language-codes"
                  placeholder="en"
                  value={form.language}
                  onChange={(e) =>
                    setForm({ ...form, language: e.target.value })
                  }
                  disabled={editingId !== null}
                  className="bg-muted border-border text-foreground placeholder:text-muted-foreground disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <datalist id="template-language-codes">
                  {COMMON_LANGUAGE_CODES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
                <p className="text-[11px] text-muted-foreground">
                  {editingId ? (
                    t('langFixed')
                  ) : (
                    <span>{t.rich('langHint', { code: (chunks) => <code>{chunks}</code> })}</span>
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-muted-foreground">{t('header')}</Label>
              <Select
                value={form.header_format}
                onValueChange={(val) =>
                  // Preserve header_content, header_media_url, and
                  // header_sample across format switches. The submit
                  // payload builder only reads the field that matches
                  // the active format, so an orphan value on a hidden
                  // field is harmless — and keeping it lets the user
                  // switch formats to compare without losing typing.
                  setForm({
                    ...form,
                    header_format: (val || 'none') as HeaderFormat,
                  })
                }
              >
                <SelectTrigger className="w-full bg-muted border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-popover border-border">
                  {HEADER_FORMATS.map((type) => (
                    <SelectItem
                      key={type}
                      value={type}
                      className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                    >
                      {type === 'none'
                        ? t('headerNone')
                        : type === 'text'
                          ? t('headerText')
                          : type === 'image'
                            ? t('headerImage')
                            : type === 'video'
                              ? t('headerVideo')
                              : t('headerDocument')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {form.header_format === 'text' && (
                <div className="space-y-2 mt-2">
                  <Input
                    id="template-header-text"
                    aria-label={t('headerTextLabel')}
                    placeholder={t.raw('headerTextPlaceholder')}
                    value={form.header_content}
                    onChange={(e) =>
                      setForm({ ...form, header_content: e.target.value })
                    }
                    maxLength={TEMPLATE_LIMITS.headerTextMaxLength}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                  />
                  {headerVarCount > 0 && (
                    <Input
                      id="template-header-sample"
                      aria-label={t('headerSampleAria')}
                      placeholder={t.raw('headerSamplePlaceholder')}
                      value={form.header_sample}
                      onChange={(e) =>
                        setForm({ ...form, header_sample: e.target.value })
                      }
                      className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                    />
                  )}
                </div>
              )}

              {headerNeedsMedia && (
                <div className="space-y-2 mt-2">
                  {headerMediaKind && (
                    <div className="flex items-center gap-2">
                      <input
                        ref={headerFileRef}
                        type="file"
                        accept={MEDIA_HEADER_SPECS[headerMediaKind].mimeTypes.join(',')}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleHeaderMediaFile(f, headerMediaKind);
                          e.target.value = '';
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={uploadingHeader}
                        onClick={() => headerFileRef.current?.click()}
                      >
                        {uploadingHeader ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {t(uploadLabelKey[headerMediaKind])}
                      </Button>
                      <span className="text-[11px] text-muted-foreground">
                        {t(uploadHintKey[headerMediaKind])}
                      </span>
                    </div>
                  )}
                  <Input
                    placeholder={t('mediaUrlPlaceholder', { format: form.header_format })}
                    value={form.header_media_url}
                    onChange={(e) =>
                      setForm({ ...form, header_media_url: e.target.value })
                    }
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                  />
                  {form.header_format === 'image' && form.header_media_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.header_media_url}
                      alt={t('headerSampleAlt')}
                      className="max-h-28 rounded-md border border-border object-contain"
                    />
                  )}
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {form.header_format === 'image'
                      ? t('imageHint')
                      : t('mediaHint')}
                    {form.header_format === 'video' &&
                      t('videoHint')}
                    {form.header_format === 'document' &&
                      t('documentHint')}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-muted-foreground">{t('bodyText')}</Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => {
                    const nextIdx = bodyVarCount + 1;
                    setForm((prev) => ({
                      ...prev,
                      body_text: `${prev.body_text}${prev.body_text && !prev.body_text.endsWith(' ') ? ' ' : ''}{{${nextIdx}}}`,
                    }));
                  }}
                >
                  <Plus className="mr-1 size-3" />
                  {`Insert {{${bodyVarCount + 1}}}`}
                </Button>
              </div>
              <Textarea
                placeholder={t.raw('bodyPlaceholder')}
                value={form.body_text}
                onChange={(e) =>
                  setForm({ ...form, body_text: e.target.value })
                }
                rows={4}
                maxLength={TEMPLATE_LIMITS.bodyMaxLength}
                className="bg-muted border-border text-foreground placeholder:text-muted-foreground resize-none"
              />
              <p className="text-[11px] text-muted-foreground">
                {t.raw('bodyHint')}
              </p>

              {bodyVarCount > 0 && (
                <div className="space-y-1.5 pt-1">
                  <Label className="text-[11px] text-muted-foreground">
                    {t('sampleValues')}
                  </Label>
                  {form.body_samples.map((val, i) => {
                    const inputId = `template-body-sample-${i}`;
                    return (
                      <Input
                        key={i}
                        id={inputId}
                        aria-label={t('sampleAria', { var: `{{${i + 1}}}` })}
                        placeholder={t('samplePlaceholder', { var: `{{${i + 1}}}` })}
                        value={val}
                        onChange={(e) => {
                          const next = [...form.body_samples];
                          next[i] = e.target.value;
                          setForm({ ...form, body_samples: next });
                        }}
                        className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-muted-foreground">{t('footer')}</Label>
              <Input
                placeholder={t('footerPlaceholder')}
                value={form.footer_text}
                onChange={(e) =>
                  setForm({ ...form, footer_text: e.target.value })
                }
                maxLength={TEMPLATE_LIMITS.footerMaxLength}
                className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-muted-foreground">{t('buttons')}</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addButton}
                  disabled={form.buttons.length >= TEMPLATE_LIMITS.maxButtonsTotal}
                  className="border-border bg-transparent text-muted-foreground hover:bg-muted h-7 text-xs"
                >
                  <Plus className="size-3" />
                  {t('addButton')}
                </Button>
              </div>
              {form.buttons.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  {t('buttonsLimit', { max: TEMPLATE_LIMITS.maxButtonsTotal })}
                </p>
              ) : (
                <div className="space-y-2">
                  {form.buttons.map((btn, i) => (
                    <div
                      key={i}
                      className="space-y-2 rounded border border-border bg-muted/50 p-2"
                    >
                      <div className="flex items-center gap-2">
                        <Select
                          value={btn.type}
                          onValueChange={(val) => {
                            // Same null guard as the Header Select
                            // (per PR 148): @base-ui Select fires
                            // onValueChange(null) on deselect.
                            if (!val) return;
                            changeButtonType(i, val as TemplateButton['type']);
                          }}
                        >
                          <SelectTrigger className="w-40 bg-muted border-border text-foreground h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="bg-popover border-border">
                            <SelectItem
                              value="QUICK_REPLY"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              {t('btnQuickReply')}
                            </SelectItem>
                            <SelectItem
                              value="URL"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              {t('btnUrl')}
                            </SelectItem>
                            <SelectItem
                              value="PHONE_NUMBER"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              {t('btnPhone')}
                            </SelectItem>
                            <SelectItem
                              value="COPY_CODE"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              {t('btnCopyCode')}
                            </SelectItem>
                            <SelectItem
                              value="CATALOG"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              Catalog Button
                            </SelectItem>
                            <SelectItem
                              value="FLOW"
                              className="text-popover-foreground focus:bg-muted focus:text-popover-foreground"
                            >
                              WhatsApp Flow (v27)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Input
                          placeholder={t('btnLabelPlaceholder')}
                          value={btn.text}
                          maxLength={TEMPLATE_LIMITS.buttonTextMaxLength}
                          onChange={(e) =>
                            updateButton(i, { text: e.target.value })
                          }
                          className="flex-1 bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeButton(i)}
                          className="text-muted-foreground hover:text-red-400 hover:bg-red-950/30 size-7"
                        >
                          <X className="size-3.5" />
                        </Button>
                      </div>
                      {btn.type === 'URL' && (
                        <div className="space-y-1 pl-1">
                          <Input
                            placeholder={t.raw('urlPlaceholder')}
                            value={btn.url}
                            onChange={(e) =>
                              updateButton(i, { url: e.target.value })
                            }
                            className="bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                          />
                          {extractVariableIndices(btn.url).length > 0 && (
                            <Input
                              placeholder={t.raw('urlSamplePlaceholder')}
                              value={btn.example ?? ''}
                              onChange={(e) =>
                                updateButton(i, { example: e.target.value })
                              }
                              className="bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                            />
                          )}
                        </div>
                      )}
                      {btn.type === 'PHONE_NUMBER' && (
                        <Input
                          placeholder={t('phonePlaceholder')}
                          value={btn.phone_number}
                          onChange={(e) =>
                            updateButton(i, { phone_number: e.target.value })
                          }
                          className="bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                        />
                      )}
                      {btn.type === 'COPY_CODE' && (
                        <Input
                          placeholder={t('codePlaceholder')}
                          value={btn.example}
                          onChange={(e) =>
                            updateButton(i, { example: e.target.value })
                          }
                          className="bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                        />
                      )}
                      {btn.type === 'FLOW' && (
                        <Input
                          placeholder="Meta Flow ID or Flow Name (optional)"
                          value={btn.flow_id ?? btn.flow_name ?? ''}
                          onChange={(e) =>
                            updateButton(i, { flow_id: e.target.value })
                          }
                          className="bg-muted border-border text-foreground placeholder:text-muted-foreground h-8 text-xs"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2 lg:sticky lg:top-0">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Live WhatsApp Preview
            </p>
            <TemplateWhatsappPreview
              name={form.name}
              headerType={form.header_format}
              headerText={form.header_content}
              headerMediaUrl={form.header_media_url}
              bodyText={form.body_text}
              bodySamples={form.body_samples}
              footerText={form.footer_text}
              buttons={form.buttons}
              templateFormat={form.template_format}
              carouselCards={form.carousel_cards}
            />
          </div>
          </div>

          <DialogFooter className="sticky bottom-0 z-10 bg-popover/95 backdrop-blur-sm border-border gap-2">
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            {!isSubmittedEdit && (
              <Button
                type="button"
                variant="secondary"
                onClick={handleSaveDraft}
                disabled={savingDraft || submitting}
              >
                {savingDraft ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Saving Draft…
                  </>
                ) : (
                  <>
                    <Save className="size-4" />
                    Save as Draft
                  </>
                )}
              </Button>
            )}
            <Button
              onClick={handleSubmit}
              disabled={submitting || savingDraft || formErrors.length > 0}
              className="bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {isSubmittedEdit ? t('saving') : t('submitting')}
                </>
              ) : isSubmittedEdit ? (
                t('saveResubmit')
              ) : (
                t('submitApproval')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Live Preview Modal */}
      <Dialog
        open={previewTemplate !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewTemplate(null);
        }}
      >
        <DialogContent className="bg-popover border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">
              {previewTemplate?.name}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {previewTemplate?.category} · {previewTemplate?.language || 'en_US'} · {previewTemplate?.status || 'DRAFT'}
            </DialogDescription>
          </DialogHeader>
          {previewTemplate && (
            <TemplateWhatsappPreview
              name={previewTemplate.name}
              headerType={previewTemplate.header_type ?? 'none'}
              headerText={previewTemplate.header_content}
              headerMediaUrl={previewTemplate.header_media_url}
              bodyText={previewTemplate.body_text}
              bodySamples={previewTemplate.sample_values?.body ?? []}
              footerText={previewTemplate.footer_text}
              buttons={previewTemplate.buttons}
              templateFormat={previewTemplate.template_format}
              carouselCards={previewTemplate.carousel_cards}
            />
          )}
          <DialogFooter>
            {previewTemplate?.status === 'APPROVED' && (
              <Link
                href={`/broadcasts/new?template=${encodeURIComponent(previewTemplate.id)}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Send className="size-3.5" />
                Use in Broadcast
              </Link>
            )}
            <Button variant="outline" onClick={() => setPreviewTemplate(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Template Testing & Live WhatsApp Send Dialog */}
      <Dialog
        open={testingTemplate !== null}
        onOpenChange={(open) => {
          if (!open) {
            setTestingTemplate(null);
            setTestResult(null);
          }
        }}
      >
        <DialogContent className="bg-popover border-border sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-popover-foreground">
              <FlaskConical className="size-4 text-primary" />
              Test Template: {testingTemplate?.name}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Run Meta v27 compliance validation or send a live test message to your WhatsApp phone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Test WhatsApp Number (with country code)</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  placeholder="e.g. 919650388585"
                  value={testPhone}
                  onChange={(e) => setTestPhone(e.target.value)}
                  className="bg-muted"
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={testingBusy}
                  onClick={() => void runTemplateTest('validate')}
                >
                  {testingBusy ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : null}
                  Validate
                </Button>
                <Button
                  type="button"
                  disabled={testingBusy || !testPhone.trim()}
                  onClick={() => void runTemplateTest('send')}
                >
                  <Send className="mr-1.5 size-3.5" />
                  Send Test
                </Button>
              </div>
            </div>

            {testResult && (
              <div
                className={`space-y-2 rounded-lg border p-3 text-xs ${
                  testResult.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10'
                    : 'border-red-500/30 bg-red-500/10'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="size-3.5" />
                    {testResult.ok ? 'Validation & Payload Passed' : 'Validation Failed'}
                  </span>
                  {testResult.audit && (
                    <span>
                      Score: {testResult.audit.overall_score}/100 ({testResult.audit.approval_probability})
                    </span>
                  )}
                </div>
                {testResult.validationError && (
                  <p className="text-red-400">{testResult.validationError}</p>
                )}
                {testResult.messageId && (
                  <p className="font-mono text-[11px] text-emerald-300">
                    Dispatched! Meta Message ID: {testResult.messageId}
                  </p>
                )}
                {testResult.renderedPreview && (
                  <p className="whitespace-pre-wrap rounded bg-background/60 p-2 text-foreground">
                    {testResult.renderedPreview}
                  </p>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirm-delete dialog. Surfacing the meta_template_id case
          separately so users understand a real Meta delete is happening,
          not just a local cleanup. */}
      <Dialog
        open={templateToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setTemplateToDelete(null);
        }}
      >
        <DialogContent className="bg-popover border-border sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-popover-foreground">{t('deleteDialogTitle')}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {templateToDelete?.meta_template_id
                ? t('deleteMetaDesc', { name: templateToDelete.name })
                : t('deleteLocalDesc', { name: templateToDelete?.name || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="bg-popover border-border">
            <Button
              variant="outline"
              onClick={() => setTemplateToDelete(null)}
              disabled={deletingId !== null}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={confirmDelete}
              disabled={deletingId !== null}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deletingId !== null ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('deleting')}
                </>
              ) : (
                t('delete')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
