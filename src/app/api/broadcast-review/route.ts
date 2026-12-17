import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { computeBroadcastDigest, hashApprovalToken } from '@/lib/broadcast-approval';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    token?: string;
    action?: 'preview' | 'approve' | 'reject';
    name?: string;
    comment?: string;
  };

  const token = body.token?.trim();
  if (!token) {
    return NextResponse.json({ error: 'Review token is required' }, { status: 400 });
  }

  const admin = await createClient();
  const tokenHash = hashApprovalToken(token);

  const { data: approval } = await admin
    .from('broadcast_approvals')
    .select('*')
    .eq('token_hash', tokenHash)
    .maybeSingle();

  if (!approval) {
    return NextResponse.json({ error: 'Invalid or revoked review link' }, { status: 404 });
  }

  if (new Date(approval.expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'This review link has expired' }, { status: 410 });
  }

  const { data: broadcast } = await admin
    .from('broadcasts')
    .select('id, account_id, name, template_name, template_language, total_recipients, scheduled_at')
    .eq('id', approval.broadcast_id)
    .maybeSingle();

  if (!broadcast) {
    return NextResponse.json({ error: 'Broadcast not found' }, { status: 404 });
  }

  const digest = computeBroadcastDigest({
    name: broadcast.name,
    templateName: broadcast.template_name,
    templateLanguage: broadcast.template_language,
    totalRecipients: broadcast.total_recipients ?? 0,
    scheduledAt: broadcast.scheduled_at ?? null,
  });

  if (approval.payload_digest !== digest) {
    return NextResponse.json(
      { error: 'This broadcast was modified after the review link was created.' },
      { status: 409 }
    );
  }

  const { data: tpl } = await admin
    .from('message_templates')
    .select('body_text')
    .eq('account_id', broadcast.account_id)
    .eq('name', broadcast.template_name)
    .maybeSingle();

  if (body.action === 'preview' || !body.action) {
    return NextResponse.json({
      preview: {
        name: broadcast.name,
        templateName: broadcast.template_name,
        language: broadcast.template_language,
        body: tpl?.body_text ?? '',
        recipientCount: broadcast.total_recipients ?? 0,
        scheduledAt: broadcast.scheduled_at ?? null,
        expiresAt: approval.expires_at,
        status: approval.status,
      },
    });
  }

  if (approval.status !== 'pending_external') {
    return NextResponse.json(
      { error: 'External review has already been submitted for this link.' },
      { status: 409 }
    );
  }

  const reviewerName = body.name?.trim();
  if (!reviewerName) {
    return NextResponse.json({ error: 'Your name is required to submit a decision.' }, { status: 400 });
  }

  const nextStatus = body.action === 'approve' ? 'pending_internal' : 'rejected';
  const { error } = await admin
    .from('broadcast_approvals')
    .update({
      status: nextStatus,
      external_name: reviewerName,
      external_comment: body.comment?.trim() || null,
      external_decided_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', approval.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true, status: nextStatus });
}
