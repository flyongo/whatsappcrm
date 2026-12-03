'use client'

import { useCallback, useEffect, useState } from 'react'
import { GitMerge, Plus, Shield, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import {
  DEFAULT_ROLE_PERMISSIONS,
  DEFAULT_ROUTING_SETTINGS,
} from '@/lib/settings/workspace-settings'
import type { RolePermissionMatrix, RoutingCustomRule, WorkspaceRoutingSettings } from '@/types'

interface MemberOption {
  id: string
  full_name: string | null
  email: string | null
  account_role: string
}

interface TeamRow {
  id: string
  name: string
  description: string | null
  lead_user_id: string | null
  members?: Array<{ user_id: string; role: string }>
}

export function GovernanceRoutingCard() {
  const [routing, setRouting] = useState<WorkspaceRoutingSettings>(DEFAULT_ROUTING_SETTINGS)
  const [members, setMembers] = useState<MemberOption[]>([])
  const [ruleName, setRuleName] = useState('')
  const [ruleField, setRuleField] = useState<RoutingCustomRule['field']>('tag')
  const [ruleValue, setRuleValue] = useState('')
  const [ruleAssignee, setRuleAssignee] = useState('')

  useEffect(() => {
    fetch('/api/account/governance')
      .then((r) => r.json())
      .then((d) => {
        if (d.routing_settings) setRouting(d.routing_settings)
        setMembers(d.members ?? [])
      })
      .catch(() => {})
  }, [])

  function addCustomRule() {
    if (!ruleValue.trim() || !ruleAssignee) {
      toast.error('Rule value and target agent are required')
      return
    }
    setRouting((prev) => ({
      ...prev,
      custom_rules: [
        ...prev.custom_rules,
        {
          id: `rule_${Date.now()}`,
          name: ruleName.trim() || `${ruleField}: ${ruleValue}`,
          field: ruleField,
          operator: 'contains',
          value: ruleValue.trim(),
          assign_to_user_id: ruleAssignee,
        },
      ],
    }))
    setRuleName('')
    setRuleValue('')
  }

  async function saveRouting() {
    const res = await fetch('/api/account/governance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routing_settings: routing }),
    })
    if (res.ok) toast.success('Chat Assignment & Equal Load Balancing saved!')
    else toast.error('Could not save routing settings')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <GitMerge className="size-4 text-primary" />
          Chat Assignment &amp; Equal Load Balancing
        </CardTitle>
        <CardDescription>
          Route new or reopened chats via Round Robin, Equal Load Balancing (fewest open chats), Online-Only filtering, and custom attribute rules.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Switch
              checked={routing.enabled}
              onCheckedChange={(v) => setRouting({ ...routing, enabled: v })}
            />
            <span className="text-sm font-medium">Enable Auto-Assignment</span>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              checked={routing.online_only}
              onCheckedChange={(v) => setRouting({ ...routing, online_only: v })}
            />
            <span className="text-sm font-medium">Assign only to Online agents</span>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium">Default Routing Strategy</label>
            <select
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={routing.strategy}
              onChange={(e) =>
                setRouting({
                  ...routing,
                  strategy: e.target.value as WorkspaceRoutingSettings['strategy'],
                })
              }
            >
              <option value="equal_load">Equal Load Balancing (Fewest Open Chats)</option>
              <option value="round_robin">Round Robin</option>
              <option value="unassigned">Leave Unassigned</option>
            </select>
          </div>
        </div>

        {/* Custom Conditional Rules */}
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Custom Assignment Rules ({routing.custom_rules.length})
          </p>
          <div className="grid gap-2 sm:grid-cols-4">
            <select
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={ruleField}
              onChange={(e) => setRuleField(e.target.value as RoutingCustomRule['field'])}
            >
              <option value="tag">Contact Tag</option>
              <option value="source">Lead Source (e.g. ctwa)</option>
              <option value="lead_stage">Lead Stage</option>
              <option value="keyword">First Message Keyword</option>
            </select>
            <Input
              placeholder="Value (e.g. VIP, dubai)"
              value={ruleValue}
              onChange={(e) => setRuleValue(e.target.value)}
            />
            <select
              className="h-9 rounded-md border border-input bg-background px-2 text-xs"
              value={ruleAssignee}
              onChange={(e) => setRuleAssignee(e.target.value)}
            >
              <option value="">Assign to agent…</option>
              {members.map((m) => {
                const uid = (m as { user_id?: string }).user_id || m.id
                return (
                  <option key={m.id} value={uid}>
                    {m.full_name || m.email}
                  </option>
                )
              })}
            </select>
            <Button size="sm" variant="outline" onClick={addCustomRule}>
              <Plus className="mr-1 size-3.5" /> Add Rule
            </Button>
          </div>

          {routing.custom_rules.map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded bg-muted px-2.5 py-1.5 text-xs">
              <span>
                If <strong>{r.field}</strong> contains <code>{r.value}</code> →{' '}
                {members.find((m) => ((m as { user_id?: string }).user_id || m.id) === r.assign_to_user_id)?.full_name || r.assign_to_user_id}
              </span>
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() =>
                  setRouting((prev) => ({
                    ...prev,
                    custom_rules: prev.custom_rules.filter((x) => x.id !== r.id),
                  }))
                }
              >
                <Trash2 className="size-3 text-destructive" />
              </Button>
            </div>
          ))}
        </div>

        <Button size="sm" onClick={saveRouting}>
          Save Routing Rules
        </Button>
      </CardContent>
    </Card>
  )
}

export function GovernanceTeamsAndPermissionsPanel() {
  const [perms, setPerms] = useState<RolePermissionMatrix>(DEFAULT_ROLE_PERMISSIONS)
  const [teams, setTeams] = useState<TeamRow[]>([])
  const [members, setMembers] = useState<MemberOption[]>([])
  const [teamName, setTeamName] = useState('')
  const [leadUserId, setLeadUserId] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/account/governance')
    const data = await res.json().catch(() => ({}))
    if (data.role_permissions) setPerms(data.role_permissions)
    setTeams(data.teams ?? [])
    setMembers(data.members ?? [])
  }, [])

  useEffect(() => {
    let active = true
    fetch('/api/account/governance')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return
        if (data.role_permissions) setPerms(data.role_permissions)
        setTeams(data.teams ?? [])
        setMembers(data.members ?? [])
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  async function savePerms() {
    const res = await fetch('/api/account/governance', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role_permissions: perms }),
    })
    if (res.ok) toast.success('Granular role permissions & PII masking saved')
    else toast.error('Could not save permissions')
  }

  async function createTeam() {
    if (!teamName.trim()) {
      toast.error('Team name required')
      return
    }
    const res = await fetch('/api/account/governance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: teamName,
        lead_user_id: leadUserId || null,
        member_ids: leadUserId ? [leadUserId] : [],
      }),
    })
    if (res.ok) {
      toast.success('Sub-team created')
      setTeamName('')
      void load()
    }
  }

  return (
    <div className="mt-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="size-4 text-primary" />
            Sub-Teams Hierarchy (Team Leads &amp; Members)
          </CardTitle>
          <CardDescription>
            Group agents into regional or functional pods (e.g. International Desk, Visa Support, CoD Team).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input
              className="max-w-xs"
              placeholder="Team Name (e.g. Dubai Sales Pod)"
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
            />
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-xs"
              value={leadUserId}
              onChange={(e) => setLeadUserId(e.target.value)}
            >
              <option value="">Select Team Lead…</option>
              {members.map((m) => {
                const uid = (m as { user_id?: string }).user_id || m.id
                return (
                  <option key={m.id} value={uid}>
                    {m.full_name || m.email}
                  </option>
                )
              })}
            </select>
            <Button size="sm" onClick={createTeam}>
              <Plus className="mr-1.5 size-4" /> Create Team
            </Button>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {teams.map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded border border-border p-3 text-xs">
                <div>
                  <p className="font-semibold text-foreground">{t.name}</p>
                  <p className="text-muted-foreground">
                    Lead: {members.find((m) => ((m as { user_id?: string }).user_id || m.id) === t.lead_user_id)?.full_name || 'Unassigned'}
                  </p>
                </div>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  onClick={async () => {
                    const res = await fetch(`/api/account/governance?id=${t.id}`, { method: 'DELETE' })
                    if (!res.ok) {
                      toast.error('Could not delete team')
                      return
                    }
                    toast.success('Team deleted')
                    void load()
                  }}
                >
                  <Trash2 className="size-3.5 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="size-4 text-primary" />
            Granular Role Permissions &amp; PII Data Masking
          </CardTitle>
          <CardDescription>
            Control phone masking, custom-field hiding, Commerce access, Campaign creation, and CSV exports per role.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {(['agent', 'viewer'] as const).map((roleKey) => (
            <div key={roleKey} className="rounded-lg border border-border p-3">
              <div className="mb-2 flex items-center gap-2">
                <Badge variant="outline" className="uppercase">
                  {roleKey}
                </Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 text-xs">
                {(
                  [
                    ['hide_phone_number', 'Hide Contact Phone (PII)'],
                    ['hide_custom_fields', 'Hide Custom Fields'],
                    ['can_manage_commerce', 'Manage Commerce & Orders'],
                    ['can_manage_campaigns', 'Launch Campaigns'],
                    ['can_manage_workflows', 'Edit Chatbot Workflows'],
                    ['can_export_data', 'Export CSV Reports'],
                  ] as const
                ).map(([permKey, label]) => (
                  <label key={permKey} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(perms[roleKey][permKey])}
                      onChange={(e) =>
                        setPerms((prev) => ({
                          ...prev,
                          [roleKey]: { ...prev[roleKey], [permKey]: e.target.checked },
                        }))
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          ))}
          <Button size="sm" onClick={savePerms}>
            Save Role Permissions
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
