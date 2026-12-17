import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AccountRole } from '@/lib/auth/roles';
import { hasMinRole } from '@/lib/auth/roles';

export type BroadcastApprovalStatus =
  | 'pending_external'
  | 'pending_internal'
  | 'approved'
  | 'rejected';

export interface BroadcastApprovalRecord {
  id: string;
  broadcast_id: string;
  account_id: string;
  status: BroadcastApprovalStatus;
  requested_by: string | null;
  token_hash: string | null;
  expires_at: string;
  payload_digest: string;
  external_name: string | null;
  external_comment: string | null;
  external_decided_at: string | null;
  internal_user_id: string | null;
  internal_comment: string | null;
  internal_decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BroadcastApprovalDto {
  status: BroadcastApprovalStatus;
  canApprove: boolean;
  canLink: boolean;
  expiresAt: string;
  externalName: string | null;
  externalComment: string | null;
  externalAt: string | null;
  internalComment: string | null;
  internalAt: string | null;
}

export function hashApprovalToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateApprovalToken(): { token: string; tokenHash: string } {
  const token = randomBytes(24).toString('base64url');
  return { token, tokenHash: hashApprovalToken(token) };
}

export function computeBroadcastDigest(input: {
  name: string;
  templateName: string;
  templateLanguage: string;
  totalRecipients: number;
  scheduledAt?: string | null;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        name: input.name,
        templateName: input.templateName,
        templateLanguage: input.templateLanguage,
        totalRecipients: input.totalRecipients,
        scheduledAt: input.scheduledAt ?? null,
      })
    )
    .digest('hex');
}

export function toApprovalDto(
  row: BroadcastApprovalRecord,
  viewerUserId: string,
  viewerRole: AccountRole
): BroadcastApprovalDto {
  const isAdmin = hasMinRole(viewerRole, 'admin');
  const isDifferentUser = !row.requested_by || row.requested_by !== viewerUserId;
  return {
    status: row.status,
    canApprove: isAdmin && isDifferentUser && row.status === 'pending_internal',
    canLink: isAdmin && (row.status === 'pending_external' || row.status === 'rejected'),
    expiresAt: row.expires_at,
    externalName: row.external_name,
    externalComment: row.external_comment,
    externalAt: row.external_decided_at,
    internalComment: row.internal_comment,
    internalAt: row.internal_decided_at,
  };
}

export async function assertBroadcastApproved(
  db: SupabaseClient,
  broadcastId: string
): Promise<{ ok: true } | { ok: false; reason: string; status: number }> {
  const { data: broadcast } = await db
    .from('broadcasts')
    .select('id, account_id, name, template_name, template_language, total_recipients, scheduled_at')
    .eq('id', broadcastId)
    .maybeSingle();

  if (!broadcast) {
    return { ok: false, reason: 'Broadcast not found', status: 404 };
  }

  if ((broadcast.total_recipients ?? 0) <= 0) {
    return { ok: false, reason: 'Broadcast has no recipients to send', status: 400 };
  }

  const { data: approval } = await db
    .from('broadcast_approvals')
    .select('*')
    .eq('broadcast_id', broadcastId)
    .maybeSingle();

  if (!approval) {
    return {
      ok: false,
      reason: 'Broadcast requires external review and internal team approval before sending.',
      status: 403,
    };
  }

  if (approval.status !== 'approved') {
    return {
      ok: false,
      reason:
        approval.status === 'pending_external'
          ? 'Waiting for external reviewer approval.'
          : approval.status === 'pending_internal'
            ? 'Waiting for internal team member approval.'
            : 'Broadcast approval was rejected.',
      status: 403,
    };
  }

  const currentDigest = computeBroadcastDigest({
    name: broadcast.name,
    templateName: broadcast.template_name,
    templateLanguage: broadcast.template_language,
    totalRecipients: broadcast.total_recipients,
    scheduledAt: broadcast.scheduled_at,
  });

  if (approval.payload_digest !== currentDigest) {
    return {
      ok: false,
      reason: 'Broadcast content or audience changed after approval. Re-approval is required.',
      status: 409,
    };
  }

  const { data: tpl } = await db
    .from('message_templates')
    .select('status')
    .eq('account_id', broadcast.account_id)
    .eq('name', broadcast.template_name)
    .maybeSingle();

  if (tpl && tpl.status !== 'APPROVED') {
    return {
      ok: false,
      reason: 'Selected WhatsApp template is not currently APPROVED by Meta.',
      status: 403,
    };
  }

  return { ok: true };
}
