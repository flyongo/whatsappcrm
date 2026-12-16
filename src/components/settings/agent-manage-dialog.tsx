'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  Copy,
  KeyRound,
  Loader2,
  Shield,
  SlidersHorizontal,
  UserCog,
} from 'lucide-react';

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
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import type { AccountMember, AgentCustomPermissions } from '@/types';

interface AgentManageDialogProps {
  member: AccountMember | null;
  allMembers: AccountMember[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

const SKILL_SUGGESTIONS = [
  'English',
  'Hindi',
  'Arabic',
  'Flights',
  'Hotels',
  'Holidays',
  'Visas',
  'VIP',
  'Billing',
];

const PERMISSION_ITEMS: Array<{
  key: keyof AgentCustomPermissions;
  label: string;
  hint: string;
}> = [
  { key: 'can_send_broadcasts', label: 'Send Broadcasts', hint: 'Launch WhatsApp campaigns' },
  { key: 'can_export_contacts', label: 'Export Contacts', hint: 'Download CSV/Excel lead lists' },
  { key: 'can_manage_templates', label: 'Manage Templates', hint: 'Create & submit Meta templates' },
  { key: 'can_view_analytics', label: 'View Analytics', hint: 'Access conversion & ROI dashboards' },
  { key: 'can_delete_messages', label: 'Delete / Archive Chats', hint: 'Clean up inbox conversations' },
  { key: 'can_manage_ai', label: 'Control AI Concierge', hint: 'Toggle AI auto-reply per chat' },
];

export function AgentManageDialog({
  member,
  allMembers,
  open,
  onOpenChange,
  onSaved,
}: AgentManageDialogProps) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [department, setDepartment] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [shiftHours, setShiftHours] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [multiDeviceEnabled, setMultiDeviceEnabled] = useState(true);
  const [maxChats, setMaxChats] = useState('15');
  const [dailyTarget, setDailyTarget] = useState('40');
  const [autoAssign, setAutoAssign] = useState(true);
  const [isSuspended, setIsSuspended] = useState(false);
  const [skills, setSkills] = useState<string[]>([]);
  const [customSkill, setCustomSkill] = useState('');
  const [permissions, setPermissions] = useState<AgentCustomPermissions>({});

  const [reassignTo, setReassignTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [generatedLink, setGeneratedLink] = useState<string | null>(null);

  useEffect(() => {
    if (!member) return;
    setFullName(member.full_name || '');
    setPhone(member.phone || '');
    setDepartment(member.department || '');
    setJobTitle(member.job_title || '');
    setShiftHours(member.shift_hours || '');
    setEmployeeCode(member.employee_code || '');
    setMultiDeviceEnabled(member.multi_device_enabled ?? true);
    setMaxChats(String(member.max_concurrent_chats ?? 15));
    setDailyTarget(String(member.daily_reply_target ?? 40));
    setAutoAssign(member.auto_assign_enabled ?? true);
    setIsSuspended(member.is_suspended ?? false);
    setSkills(member.skills ?? []);
    setPermissions(member.custom_permissions ?? {});
    setReassignTo('');
    setGeneratedLink(null);
  }, [member]);

  if (!member) return null;

  const otherAgents = allMembers.filter(
    (m) => m.user_id !== member.user_id && !m.is_suspended,
  );

  function toggleSkill(skill: string) {
    setSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill],
    );
  }

  function addCustomSkill() {
    const trimmed = customSkill.trim();
    if (!trimmed) return;
    if (!skills.includes(trimmed)) setSkills((prev) => [...prev, trimmed]);
    setCustomSkill('');
  }

  async function handleSave() {
    if (!member) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/account/members/${member.user_id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: fullName.trim() || member.full_name,
          phone: phone.trim() || null,
          department: department.trim() || null,
          job_title: jobTitle.trim() || null,
          shift_hours: shiftHours.trim() || null,
          employee_code: employeeCode.trim() || null,
          multi_device_enabled: multiDeviceEnabled,
          max_concurrent_chats: Number(maxChats) || 15,
          daily_reply_target: Number(dailyTarget) || 40,
          auto_assign_enabled: autoAssign,
          is_suspended: isSuspended,
          skills,
          custom_permissions: permissions,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not update agent settings');
        return;
      }
      toast.success(`Updated ${fullName || member.email || 'agent'}`);
      onSaved();
      onOpenChange(false);
    } catch {
      toast.error('Network error while saving agent');
    } finally {
      setSaving(false);
    }
  }

  async function handleReassignChats() {
    if (!member) return;
    setActionBusy('reassign');
    try {
      const res = await fetch(`/api/account/members/${member.user_id}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reassign_chats',
          targetUserId: reassignTo || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not reassign chats');
        return;
      }
      toast.success(`Reassigned ${data.reassignedCount ?? 0} open conversation(s)`);
      onSaved();
    } catch {
      toast.error('Network error while reassigning chats');
    } finally {
      setActionBusy(null);
    }
  }

  async function handleGenerateLoginLink() {
    if (!member) return;
    setActionBusy('login_link');
    try {
      const res = await fetch(`/api/account/members/${member.user_id}/actions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send_login_link' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not generate login link');
        return;
      }
      setGeneratedLink(data.loginLink);
      toast.success('One-time recovery/login link generated!');
    } catch {
      toast.error('Network error while generating link');
    } finally {
      setActionBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover border-border max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-popover-foreground">
            <UserCog className="size-4 text-primary" />
            Manage Agent: {member.full_name || member.email || 'Team Member'}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Configure department, chat capacity, auto-assignment, granular permissions, and security controls.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Workload Snapshot */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 text-center">
              <p className="text-lg font-bold text-foreground">{member.open_chats_count ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">Open Chats</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 text-center">
              <p className="text-lg font-bold text-foreground">{member.messages_sent_7d ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">Replies (7d)</p>
            </div>
            <div className="rounded-lg border border-border bg-muted/40 p-2.5 text-center">
              <p className="text-lg font-bold text-foreground">{member.resolved_chats_count ?? 0}</p>
              <p className="text-[11px] text-muted-foreground">Resolved Chats</p>
            </div>
          </div>

          {/* Profile & Shift */}
          <div className="space-y-3 rounded-xl border border-border p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <SlidersHorizontal className="size-3.5 text-primary" /> Profile &amp; Shift
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Full Name</Label>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">WhatsApp / Phone</Label>
                <Input
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Department</Label>
                <Input
                  placeholder="Sales, Support, Flights, Visa…"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Job Title</Label>
                <Input
                  placeholder="Senior Travel Consultant"
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Shift Hours</Label>
                <Input
                  placeholder="09:30 - 18:30 IST"
                  value={shiftHours}
                  onChange={(e) => setShiftHours(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Employee ID / Code</Label>
                <Input
                  placeholder="EMP-101"
                  value={employeeCode}
                  onChange={(e) => setEmployeeCode(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Max Chats</Label>
                  <Input
                    type="number"
                    min={1}
                    max={200}
                    value={maxChats}
                    onChange={(e) => setMaxChats(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Daily Target</Label>
                  <Input
                    type="number"
                    min={1}
                    max={1000}
                    value={dailyTarget}
                    onChange={(e) => setDailyTarget(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <Label className="text-xs text-muted-foreground">Skills &amp; Languages</Label>
              <div className="flex flex-wrap gap-1.5">
                {Array.from(new Set([...SKILL_SUGGESTIONS, ...skills])).map((s) => {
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
              <div className="flex gap-2 pt-1">
                <Input
                  placeholder="Add custom skill (e.g. Europe, Charter)..."
                  value={customSkill}
                  onChange={(e) => setCustomSkill(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomSkill();
                    }
                  }}
                  className="h-8 text-xs"
                />
                <Button type="button" size="sm" variant="outline" onClick={addCustomSkill}>
                  Add
                </Button>
              </div>
            </div>
          </div>

          {/* Routing & Access Switches */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-xl border border-border p-3">
              <div>
                <p className="text-xs font-semibold text-foreground">Auto-Assign</p>
                <p className="text-[11px] text-muted-foreground">
                  Round Robin / Load Balance
                </p>
              </div>
              <Switch checked={autoAssign} onCheckedChange={setAutoAssign} />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-border p-3">
              <div>
                <p className="text-xs font-semibold text-foreground">Multi-System</p>
                <p className="text-[11px] text-muted-foreground">
                  PC + Mobile PWA logins
                </p>
              </div>
              <Switch checked={multiDeviceEnabled} onCheckedChange={setMultiDeviceEnabled} />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-red-500/30 bg-red-500/5 p-3">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Ban className="size-3.5 text-red-500" /> Suspend
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Pause agent access
                </p>
              </div>
              <Switch checked={isSuspended} onCheckedChange={setIsSuspended} />
            </div>
          </div>

          {/* Granular Permission Overrides */}
          <div className="space-y-2.5 rounded-xl border border-border p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              <Shield className="size-3.5 text-primary" /> Granular Agent Permissions
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PERMISSION_ITEMS.map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs cursor-pointer"
                >
                  <div>
                    <p className="font-medium text-foreground">{item.label}</p>
                    <p className="text-[10px] text-muted-foreground">{item.hint}</p>
                  </div>
                  <Switch
                    checked={Boolean(permissions[item.key])}
                    onCheckedChange={(val) =>
                      setPermissions((prev) => ({ ...prev, [item.key]: val }))
                    }
                  />
                </label>
              ))}
            </div>
          </div>

          {/* Quick Operations: Reassign Chats + Login Link */}
          <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Quick Owner Operations
            </p>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reassignTo}
                onChange={(e) => setReassignTo(e.target.value)}
                className="h-9 flex-1 min-w-[180px] rounded-md border border-input bg-background px-3 text-xs"
              >
                <option value="">Unassign open chats (return to queue)</option>
                {otherAgents.map((a) => (
                  <option key={a.user_id} value={a.user_id}>
                    Reassign to {a.full_name || a.email}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={actionBusy === 'reassign'}
                onClick={handleReassignChats}
              >
                {actionBusy === 'reassign' ? (
                  <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                ) : (
                  <ArrowRightLeft className="mr-1.5 size-3.5" />
                )}
                Reassign Open Chats
              </Button>
            </div>

            {member.email && (
              <div className="space-y-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actionBusy === 'login_link'}
                  onClick={handleGenerateLoginLink}
                >
                  {actionBusy === 'login_link' ? (
                    <Loader2 className="mr-1.5 size-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="mr-1.5 size-3.5" />
                  )}
                  Generate Password Reset / Login Link
                </Button>

                {generatedLink && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
                    <input
                      readOnly
                      value={generatedLink}
                      className="flex-1 bg-transparent font-mono text-[11px] text-foreground outline-none"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        navigator.clipboard.writeText(generatedLink);
                        toast.success('Login link copied!');
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="bg-popover border-border">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? (
              <>
                <Loader2 className="mr-1.5 size-4 animate-spin" />
                Saving…
              </>
            ) : (
              'Save Agent Settings'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
