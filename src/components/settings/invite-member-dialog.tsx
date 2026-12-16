'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Lightbulb,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';

type InviteRole = 'admin' | 'agent' | 'viewer';
type InviteMode = 'email' | 'link' | 'direct';

interface InviteMemberDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

const EXPIRY_OPTIONS = [
  { value: '1', labelKey: 'days1' },
  { value: '7', labelKey: 'days7' },
  { value: '30', labelKey: 'days30' },
];

const DEPARTMENT_PRESETS = [
  'Sales',
  'Support',
  'Flights',
  'Holidays',
  'Visa',
  'Operations',
  'Billing',
];

const SKILL_PRESETS = [
  'English',
  'Hindi',
  'Arabic',
  'Flights',
  'Hotels',
  'Visas',
  'VIP',
  'Billing',
];

const MAX_LABEL_LEN = 80;

interface CreatedInvite {
  mode: InviteMode;
  url: string;
  role: InviteRole;
  expiresInDays: number;
  accountName: string;
  email?: string | null;
  fullName?: string | null;
  phone?: string | null;
  emailDispatched?: boolean;
  emailNote?: string | null;
  temporaryPassword?: string;
  employeeCode?: string | null;
  multiDeviceEnabled?: boolean;
  forcePasswordChange?: boolean;
  department?: string | null;
}

function makeStrongPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  return Array.from({ length: 12 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export function InviteMemberDialog({
  open,
  onOpenChange,
  onCreated,
}: InviteMemberDialogProps) {
  const t = useTranslations('Settings.invite');
  const tRoles = useTranslations('Settings.roles');
  const { account } = useAuth();

  const [mode, setMode] = useState<InviteMode>('email');
  const [role, setRole] = useState<InviteRole>('agent');
  const [expiry, setExpiry] = useState<string>('7');
  const [label, setLabel] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [maxChats, setMaxChats] = useState('15');
  const [employeeCode, setEmployeeCode] = useState('');
  const [multiDeviceEnabled, setMultiDeviceEnabled] = useState(true);
  const [forcePasswordChange, setForcePasswordChange] = useState(true);
  const [tempPassword, setTempPassword] = useState('');
  const [showPassword, setShowPassword] = useState(true);
  const [showQr, setShowQr] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreatedInvite | null>(null);

  function reset() {
    setMode('email');
    setRole('agent');
    setExpiry('7');
    setLabel('');
    setEmail('');
    setFullName('');
    setPhone('');
    setDepartment('');
    setJobTitle('');
    setSkills([]);
    setMaxChats('15');
    setEmployeeCode('');
    setMultiDeviceEnabled(true);
    setForcePasswordChange(true);
    setTempPassword('');
    setShowPassword(true);
    setShowQr(false);
    setResult(null);
    setSubmitting(false);
  }

  function toggleSkill(skill: string) {
    setSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill],
    );
  }

  async function handleCreate() {
    const trimmedLabel = label.trim();
    if (trimmedLabel.length > MAX_LABEL_LEN) {
      toast.error(t('labelTooLong', { max: MAX_LABEL_LEN }));
      return;
    }

    const trimmedEmail = email.trim();
    if ((mode === 'email' || mode === 'direct') && !trimmedEmail) {
      toast.error('Please enter the agent/employee email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/account/invitations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          role,
          expiresInDays: Number(expiry),
          label: trimmedLabel || undefined,
          email: trimmedEmail || undefined,
          fullName: fullName.trim() || undefined,
          phone: phone.trim() || undefined,
          department: department.trim() || undefined,
          jobTitle: jobTitle.trim() || undefined,
          skills,
          maxConcurrentChats: Number(maxChats) || 15,
          employeeCode: employeeCode.trim() || undefined,
          multiDeviceEnabled,
          forcePasswordChange,
          temporaryPassword: tempPassword.trim() || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('createFailed'));
        return;
      }

      if (data.provisioned) {
        setResult({
          mode: 'direct',
          url: data.loginUrl,
          role,
          expiresInDays: 0,
          accountName: account?.name ?? t('fallbackAccountName'),
          email: data.member?.email,
          fullName: data.member?.full_name,
          phone: phone.trim() || null,
          temporaryPassword: data.temporaryPassword,
          employeeCode: data.member?.employee_code,
          multiDeviceEnabled: data.member?.multi_device_enabled,
          forcePasswordChange: data.member?.force_password_change,
          department: data.member?.department,
        });
        toast.success('Employee account created and ready for login!');
      } else {
        setResult({
          mode,
          url: data.url,
          role,
          expiresInDays: data.expiresInDays,
          accountName: account?.name ?? t('fallbackAccountName'),
          email: data.invitedEmail,
          fullName: fullName.trim() || null,
          phone: data.invitedPhone,
          emailDispatched: data.emailDispatched,
          emailNote: data.emailNote,
        });
        toast.success(
          data.emailDispatched
            ? `Invite sent to ${data.invitedEmail} and link generated!`
            : 'Invite link generated!',
        );
      }

      onCreated();
    } catch (err) {
      console.error('[InviteMemberDialog] create error:', err);
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copyText(value: string, labelText = 'Copied to clipboard') {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(labelText);
    } catch {
      toast.error(t('clipboardBlocked'));
    }
  }

  function whatsappShareUrl(res: CreatedInvite): string {
    const digits = (res.phone || '').replace(/\D/g, '');
    const text =
      res.mode === 'direct'
        ? `Hi ${res.fullName || 'there'}, your ${res.accountName} CRM account is ready!\n\nLogin: ${res.url}\nEmail: ${res.email}\nTemporary Password: ${res.temporaryPassword}\n\nPlease sign in and change your password.`
        : t('whatsappMessage', {
            accountName: res.accountName,
            expiresInDays: res.expiresInDays,
            url: res.url,
          });
    return digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
  }

  function mailtoShareUrl(res: CreatedInvite): string {
    const subject =
      res.mode === 'direct'
        ? `Your ${res.accountName} CRM Login Credentials`
        : `You're invited to join ${res.accountName} CRM`;
    const body =
      res.mode === 'direct'
        ? `Hi ${res.fullName || 'there'},\n\nYour ${res.accountName} CRM account has been created (${tRoles(res.role)}).\n\nLogin URL: ${res.url}\nEmail: ${res.email}\nTemporary Password: ${res.temporaryPassword}\n\nWelcome to the team!`
        : `Hi ${res.fullName || 'there'},\n\nYou've been invited to join ${res.accountName} as ${tRoles(res.role)}.\n\nAccept your invite here (valid for ${res.expiresInDays} days):\n${res.url}`;
    return `mailto:${encodeURIComponent(res.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="bg-popover border-border max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-popover-foreground">
                <Sparkles className="size-4 text-primary" />
                {result.mode === 'direct'
                  ? 'Employee Account Provisioned'
                  : t('inviteCreated')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {result.mode === 'direct' ? (
                  <>
                    <strong>{result.fullName || result.email}</strong> can sign in immediately as{' '}
                    <strong>{tRoles(result.role)}</strong>.
                  </>
                ) : (
                  t.rich('inviteCreatedDesc', {
                    role: tRoles(result.role),
                    days: result.expiresInDays,
                    bold: (chunks: React.ReactNode) => <strong>{chunks}</strong>,
                  })
                )}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2">
              {result.email && result.mode !== 'direct' && (
                <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs">
                  <span className="flex items-center gap-2 text-foreground">
                    <Mail className="size-3.5 text-primary" />
                    {result.email}
                  </span>
                  {result.emailDispatched ? (
                    <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">
                      <CheckCircle2 className="mr-1 size-3" /> Email Sent
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-muted-foreground">
                      Share Link Manually
                    </Badge>
                  )}
                </div>
              )}

              {result.mode === 'direct' ? (
                <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                    <span className="flex items-center gap-1.5 font-semibold text-foreground">
                      <Laptop className="size-3.5 text-primary" />
                      Multi-System Employee Welcome Pack
                    </span>
                    <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30 text-[10px]">
                      {result.multiDeviceEnabled !== false
                        ? 'Desktop + Android + iOS PWA Ready'
                        : 'Single-System Policy'}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Login URL:</span>
                    <span className="font-mono text-foreground truncate">{result.url}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">User ID (Email):</span>
                    <span className="font-mono font-medium text-foreground">{result.email}</span>
                  </div>
                  {result.employeeCode && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Employee ID:</span>
                      <span className="font-mono font-medium text-foreground">{result.employeeCode}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">Password:</span>
                    <div className="flex items-center gap-1.5">
                      <code className="rounded bg-background px-2 py-0.5 font-mono font-semibold text-foreground border border-border">
                        {result.temporaryPassword}
                      </code>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          copyText(
                            `Welcome to ${result.accountName} CRM!\n\nLogin URL: ${result.url}\nUser ID (Email): ${result.email}${result.employeeCode ? `\nEmployee ID: ${result.employeeCode}` : ''}\nPassword: ${result.temporaryPassword}${result.department ? `\nDepartment: ${result.department}` : ''}\n\nMulti-Device Tip: Open the Login URL in Chrome/Edge (Desktop/Android) or Safari (iOS) and tap "Install App" for instant desktop & mobile notifications.`,
                            'Full Multi-System Welcome Pack copied!',
                          )
                        }
                      >
                        <Copy className="mr-1 size-3.5" /> Copy Pack
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <Label className="text-muted-foreground">{t('inviteLink')}</Label>
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={result.url}
                      className="bg-muted border-border text-foreground font-mono text-xs"
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <Button
                      type="button"
                      onClick={() => copyText(result.url, t('copied'))}
                      className="bg-primary hover:bg-primary/90 text-primary-foreground shrink-0"
                    >
                      <Copy className="size-4" />
                      {t('copy')}
                    </Button>
                  </div>

                  <div className="flex items-center justify-between">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowQr((v) => !v)}
                      className="text-xs text-muted-foreground"
                    >
                      <QrCode className="mr-1.5 size-3.5" />
                      {showQr ? 'Hide QR Code' : 'Show Mobile Scan QR Code'}
                    </Button>
                  </div>

                  {showQr && (
                    <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-white p-4">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(result.url)}`}
                        alt="Invite QR Code"
                        className="size-36"
                      />
                      <p className="text-[11px] text-slate-600">
                        Scan with employee&apos;s phone camera to join immediately
                      </p>
                    </div>
                  )}
                </>
              )}

              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-200">
                <strong className="font-semibold">
                  {result.mode === 'direct' ? 'Save credentials now:' : t('saveLinkNow')}
                </strong>{' '}
                {result.mode === 'direct'
                  ? 'This temporary password is shown only once. Share it securely with your employee.'
                  : t('saveLinkHint')}
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <a
                  href={whatsappShareUrl(result)}
                  target="_blank"
                  rel="noreferrer noopener"
                  className={buttonVariants({
                    variant: 'outline',
                    className: 'w-full border-border text-foreground hover:bg-muted',
                  })}
                >
                  <MessageCircle className="size-4 text-emerald-500" />
                  {t('sendViaWhatsApp')}
                </a>
                <a
                  href={mailtoShareUrl(result)}
                  className={buttonVariants({
                    variant: 'outline',
                    className: 'w-full border-border text-foreground hover:bg-muted',
                  })}
                >
                  <Mail className="size-4 text-primary" />
                  Send via Email App
                </a>
              </div>
            </div>

            <DialogFooter className="bg-popover border-border">
              <Button
                onClick={() => onOpenChange(false)}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {t('done')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-popover-foreground">
                <UserPlus className="size-4 text-primary" />
                Add or Invite Agent / Employee
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Invite via email &amp; link, generate a quick share link, or instantly create an employee login with department, skills, and chat capacity.
              </DialogDescription>
            </DialogHeader>

            {/* Owner Smart Advisor */}
            <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs">
              <div className="flex items-start gap-2">
                <Lightbulb className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">
                    Owner Guide: User ID, Password &amp; Multi-System Logins
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {mode === 'direct'
                      ? 'Instant Login gives your employee a ready-to-use User ID (Email) & Password immediately — ideal for multi-system setups (Office PC, Laptop, Android & iOS PWA) with zero email delay.'
                      : mode === 'email'
                        ? 'Email + Link sends an official invite email and a one-time link + QR code so the employee sets their own private password.'
                        : 'Quick Link generates a one-time onboarding URL you can drop in WhatsApp or Slack.'}
                  </p>
                </div>
              </div>
            </div>

            {/* Onboarding Mode Switcher */}
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-muted/50 p-1">
              <button
                type="button"
                onClick={() => setMode('email')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  mode === 'email'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Mail className="size-3.5" />
                Email + Link
              </button>
              <button
                type="button"
                onClick={() => setMode('link')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  mode === 'link'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Link2 className="size-3.5" />
                Quick Link
              </button>
              <button
                type="button"
                onClick={() => setMode('direct')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                  mode === 'direct'
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <KeyRound className="size-3.5" />
                Instant Login
              </button>
            </div>

            <div className="space-y-4 py-1">
              {(mode === 'email' || mode === 'direct') && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">
                      Employee Email <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="email"
                      placeholder="agent@company.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="bg-muted border-border text-foreground"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">Full Name</Label>
                    <Input
                      placeholder="e.g. Sara Sharma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="bg-muted border-border text-foreground"
                    />
                  </div>
                </div>
              )}

              {mode === 'direct' && (
                <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Employee ID / Code <span className="text-[11px] font-normal">(optional)</span>
                      </Label>
                      <Input
                        placeholder="e.g. EMP-101"
                        value={employeeCode}
                        onChange={(e) => setEmployeeCode(e.target.value)}
                        className="bg-background border-border text-foreground font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs text-muted-foreground">
                        Password <span className="text-[11px] font-normal">(auto if blank)</span>
                      </Label>
                      <div className="flex gap-1.5">
                        <div className="relative flex-1">
                          <Input
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Auto-generated strong password"
                            value={tempPassword}
                            onChange={(e) => setTempPassword(e.target.value)}
                            className="bg-background border-border pr-8 text-foreground font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            title={showPassword ? 'Hide password' : 'Show password'}
                          >
                            {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                          </button>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setTempPassword(makeStrongPassword())}
                          title="Generate strong 12-char password"
                        >
                          <RefreshCw className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-2 text-[11px] cursor-pointer">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        <Laptop className="size-3.5 text-primary" /> Multi-System Login
                      </span>
                      <Switch
                        checked={multiDeviceEnabled}
                        onCheckedChange={setMultiDeviceEnabled}
                      />
                    </label>
                    <label className="flex items-center justify-between rounded-lg border border-border bg-background px-2.5 py-2 text-[11px] cursor-pointer">
                      <span className="flex items-center gap-1.5 font-medium text-foreground">
                        <ShieldCheck className="size-3.5 text-emerald-500" /> Change on 1st Login
                      </span>
                      <Switch
                        checked={forcePasswordChange}
                        onCheckedChange={setForcePasswordChange}
                      />
                    </label>
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">{t('roleLabel')}</Label>
                  <Select value={role} onValueChange={(v) => v && setRole(v as InviteRole)}>
                    <SelectTrigger className="w-full bg-muted border-border text-foreground">
                      <SelectValue>{tRoles(role)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">{tRoles('admin')}</SelectItem>
                      <SelectItem value="agent">{tRoles('agent')}</SelectItem>
                      <SelectItem value="viewer">{tRoles('viewer')}</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-muted-foreground">
                    {tRoles(`${role}Hint` as 'adminHint' | 'agentHint' | 'viewerHint')}
                  </p>
                </div>

                {mode !== 'direct' ? (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">{t('validForLabel')}</Label>
                    <Select value={expiry} onValueChange={(v) => v && setExpiry(v)}>
                      <SelectTrigger className="w-full bg-muted border-border text-foreground">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {EXPIRY_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {t(opt.labelKey as Parameters<typeof t>[0])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground">WhatsApp / Phone</Label>
                    <Input
                      placeholder="+91 98765 43210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="bg-muted border-border text-foreground"
                    />
                  </div>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Department</Label>
                  <Input
                    placeholder="e.g. Sales, Flights"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    list="dept-presets"
                    className="bg-muted border-border text-foreground"
                  />
                  <datalist id="dept-presets">
                    {DEPARTMENT_PRESETS.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Job Title</Label>
                  <Input
                    placeholder="e.g. Travel Advisor"
                    value={jobTitle}
                    onChange={(e) => setJobTitle(e.target.value)}
                    className="bg-muted border-border text-foreground"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Max Open Chats</Label>
                  <Input
                    type="number"
                    min={1}
                    max={200}
                    value={maxChats}
                    onChange={(e) => setMaxChats(e.target.value)}
                    className="bg-muted border-border text-foreground"
                  />
                </div>
              </div>

              {mode === 'email' && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    WhatsApp / Phone <span className="text-[11px] font-normal">(optional, for 1-click WhatsApp invite)</span>
                  </Label>
                  <Input
                    placeholder="+91 98765 43210"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="bg-muted border-border text-foreground"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Skills &amp; Languages</Label>
                <div className="flex flex-wrap gap-1.5">
                  {SKILL_PRESETS.map((s) => {
                    const active = skills.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => toggleSkill(s)}
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                          active
                            ? 'border-primary bg-primary/15 text-primary'
                            : 'border-border bg-muted/50 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {active ? '✓ ' : '+ '}
                        {s}
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode !== 'direct' && (
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">
                    {t('labelTitle')}{' '}
                    <span className="text-xs text-muted-foreground">{t('optional')}</span>
                  </Label>
                  <Input
                    placeholder={t('labelPlaceholder')}
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    maxLength={MAX_LABEL_LEN}
                    className="bg-muted border-border text-foreground placeholder:text-muted-foreground"
                  />
                </div>
              )}
            </div>

            <DialogFooter className="bg-popover border-border">
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="border-border text-muted-foreground hover:bg-muted"
              >
                {t('cancel')}
              </Button>
              <Button
                onClick={handleCreate}
                disabled={submitting}
                className="bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {mode === 'direct' ? 'Creating Account…' : t('creating')}
                  </>
                ) : mode === 'direct' ? (
                  'Create Employee Login'
                ) : mode === 'email' ? (
                  'Send Email & Generate Link'
                ) : (
                  t('generateLink')
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
