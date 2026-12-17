import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account';
import { hasMinRole } from '@/lib/auth/roles';
import {
  computeBroadcastDigest,
  generateApprovalToken,
  toApprovalDto,
  type BroadcastApprovalRecord,
} from '@/lib/broadcast-approval';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await getCurrentAccount();

  const admin = await createClient();
  const { data: broadcast } = await admin
    .from('broadcasts')
    .select('id, account_id, user_id, name, template_name, template_language, total_recipients, scheduled_at')
    .eq('id', id)
    .eq('account_id', auth.accountId)
    .maybeSingle();

  if (!broadcast) {
    return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
  }

  let { data: approval } = await admin
    .from('broadcast_approvals')
    .select('*')
    .eq('broadcast_id', id)
    .maybeSingle();

  if (!approval) {
    const { tokenHash } = generateApprovalToken();
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const digest = computeBroadcastDigest({
      name: broadcast.name,
      templateName: broadcast.template_name,
      templateLanguage: broadcast.template_language,
      totalRecipients: broadcast.total_recipients ?? 0,
      scheduledAt: broadcast.scheduled_at ?? null,
    });
    const { data: inserted } = await admin
      .from('broadcast_approvals')
      .insert({
        broadcast_id: id,
        account_id: auth.accountId,
        status: 'pending_external',
        requested_by: broadcast.user_id ?? auth.userId,
        token_hash: tokenHash,
        expires_at: expiresAt,
        payload_digest: digest,
      })
      .select('*')
      .single();
    approval = inserted;
  }

  return NextResponse.json({
    approval: toApprovalDto(approval as BroadcastApprovalRecord, auth.userId, auth.role),
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const auth = await getCurrentAccount();
  if (!hasMinRole(auth.role, 'admin')) {
    return NextResponse.json({ error: 'Admin role required' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: 'link' | 'approve' | 'reject';
    comment?: string;
  };
  const admin = await createClient();

  const { data: broadcast } = await admin
    .from('broadcasts')
    .select('id, account_id, user_id, name, template_name, template_language, total_recipients, scheduled_at, status')
    .eq('id', id)
    .eq('account_id', auth.accountId)
    .maybeSingle();

  if (!broadcast) {
    return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
  }

  if ((broadcast.total_recipients ?? 0) <= 0) {
    return NextResponse.json({ error: 'Cannot approve a broadcast with 0 recipients' }, { status: 400 });
  }

  const digest = computeBroadcastDigest({
    name: broadcast.name,
    templateName: broadcast.template_name,
    templateLanguage: broadcast.template_language,
    totalRecipients: broadcast.total_recipients,
    scheduledAt: broadcast.scheduled_at ?? null,
  });

  if (body.action === 'link') {
    const { token, tokenHash } = generateApprovalToken();
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const { data: updated, error } = await admin
      .from('broadcast_approvals')
      .upsert(
        {
          broadcast_id: id,
          account_id: auth.accountId,
          status: 'pending_external',
          requested_by: broadcast.user_id ?? auth.userId,
          token_hash: tokenHash,
          expires_at: expiresAt,
          payload_digest: digest,
          external_name: null,
          external_comment: null,
          external_decided_at: null,
          internal_user_id: null,
          internal_comment: null,
          internal_decided_at: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'broadcast_id' }
      )
      .select('*')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({
      approval: toApprovalDto(updated as BroadcastApprovalRecord, auth.userId, auth.role),
      token,
    });
  }

  const { data: existing } = await admin
    .from('broadcast_approvals')
    .select('*')
    .eq('broadcast_id', id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: 'Approval record not found' }, { status: 404 });
  }

  if (body.action === 'reject') {
    const { data: updated, error } = await admin
      .from('broadcast_approvals')
      .update({
        status: 'rejected',
        internal_user_id: auth.userId,
        internal_comment: body.comment?.trim() || null,
        internal_decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('broadcast_id', id)
      .select('*')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({
      approval: toApprovalDto(updated as BroadcastApprovalRecord, auth.userId, auth.role),
    });
  }

  if (body.action === 'approve') {
    if (existing.status !== 'pending_internal') {
      return NextResponse.json(
        { error: 'External reviewer approval is required first.' },
        { status: 409 }
      );
    }
    if (existing.requested_by && existing.requested_by === auth.userId) {
      return NextResponse.json(
        { error: 'A different team member must approve this broadcast.' },
        { status: 403 }
      );
    }
    if (existing.payload_digest !== digest) {
      return NextResponse.json(
        { error: 'Broadcast changed after external review. Generate a new review link.' },
        { status: 409 }
      );
    }

    const { data: tpl } = await admin
      .from('message_templates')
      .select('status')
      .eq('account_id', auth.accountId)
      .eq('name', broadcast.template_name)
      .maybeSingle();
    if (tpl && tpl.status !== 'APPROVED') {
      return NextResponse.json(
        { error: 'Template is not currently APPROVED by Meta.' },
        { status: 403 }
      );
    }

    const { data: updated, error } = await admin
      .from('broadcast_approvals')
      .update({
        status: 'approved',
        internal_user_id: auth.userId,
        internal_comment: body.comment?.trim() || null,
        internal_decided_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('broadcast_id', id)
      .select('*')
      .single();

    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    if (broadcast.scheduled_at) {
      await admin
        .from('broadcasts')
        .update({ status: 'scheduled', updated_at: new Date().toISOString() })
        .eq('id', id);
    }

    return NextResponse.json({
      approval: toApprovalDto(updated as BroadcastApprovalRecord, auth.userId, auth.role),
    });
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}
