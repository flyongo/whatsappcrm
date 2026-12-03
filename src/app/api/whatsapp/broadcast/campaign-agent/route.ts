import { after, NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { deliverBroadcast } from '@/lib/whatsapp/broadcast-core'
import {
  claimBroadcastDelivery,
  markBroadcastSending,
  planBroadcastResume,
  releaseBroadcastDelivery,
} from '@/lib/whatsapp/broadcast-resume'
import type { MessageTemplate } from '@/types'

export const maxDuration = 300

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      action?: 'plan' | 'launch'
      goal?: string
      agentName?: string
      templateName?: string
      templateLanguage?: string
      abVariantTemplateName?: string
      audienceMode?: 'all' | 'opted_in' | 'tag' | 'segment' | 'list'
      tagIds?: string[]
      segmentId?: string
      listId?: string
      followupEnabled?: boolean
      followupHours?: number
      followupMessage?: string
      autoRetryEnabled?: boolean
      scheduledAt?: string | null
      useMmLite?: boolean
    } | null

    if (!body || !body.action) {
      return NextResponse.json({ error: 'action is required' }, { status: 400 })
    }

    if (body.action === 'plan') {
      const goal = body.goal?.trim() ?? ''
      if (!goal) {
        return NextResponse.json({ error: 'goal is required' }, { status: 400 })
      }

      const { data: templates } = await supabase
        .from('message_templates')
        .select('name, category, language, status, body_text')
        .eq('account_id', accountId)
        .eq('status', 'APPROVED')
        .order('created_at', { ascending: false })
        .limit(30)

      const approved = (templates ?? []) as Array<
        Pick<MessageTemplate, 'name' | 'category' | 'language' | 'body_text'>
      >

      let recommendedTemplate = approved[0]?.name ?? ''
      let abVariantTemplate = approved[1]?.name ?? ''
      let rationale =
        'Selected top approved WhatsApp template matching your campaign goal with automated failed-message retry and 6h follow-up enabled.'
      let suggestedFollowup =
        'Namaste! Just checking in on our travel offer we shared earlier — reply YES to lock this fare or talk to our India desk.'

      const aiCfg = await loadInternalAiConfig(supabase, accountId).catch(() => null)
      if (aiCfg && approved.length > 0) {
        try {
          const out = await generateReply({
            config: aiCfg,
            systemPrompt:
              'You are an Indian WhatsApp Campaign Agent planner. Return STRICT JSON: {"templateName":"...", "abVariantTemplateName":"...", "rationale":"...", "suggestedFollowup":"..."}. Choose only from approved template names provided.',
            messages: [
              {
                role: 'user',
                content: `Goal: ${goal}\nApproved templates: ${JSON.stringify(
                  approved.map((t) => ({ name: t.name, category: t.category, body: t.body_text.slice(0, 140) })),
                )}`,
              },
            ],
          })
          const match = out.text.match(/\{[\s\S]*\}/)
          if (match) {
            const parsed = JSON.parse(match[0]) as Record<string, unknown>
            if (
              typeof parsed.templateName === 'string' &&
              approved.some((t) => t.name === parsed.templateName)
            ) {
              recommendedTemplate = parsed.templateName
            }
            if (
              typeof parsed.abVariantTemplateName === 'string' &&
              approved.some((t) => t.name === parsed.abVariantTemplateName)
            ) {
              abVariantTemplate = parsed.abVariantTemplateName
            }
            if (typeof parsed.rationale === 'string' && parsed.rationale.trim()) {
              rationale = parsed.rationale.trim()
            }
            if (typeof parsed.suggestedFollowup === 'string' && parsed.suggestedFollowup.trim()) {
              suggestedFollowup = parsed.suggestedFollowup.trim()
            }
          }
        } catch {
          // deterministic fallback already populated
        }
      }

      return NextResponse.json({
        approvedTemplates: approved,
        recommendedTemplate,
        abVariantTemplate,
        rationale,
        suggestedFollowup,
      })
    }

    // action === 'launch'
    const templateName = body.templateName?.trim()
    if (!templateName) {
      return NextResponse.json({ error: 'templateName is required' }, { status: 400 })
    }

    // Resolve recipient contact ids
    let contactIds: string[] = []
    if (body.audienceMode === 'list' && body.listId) {
      const { data: members } = await supabase
        .from('contact_list_members')
        .select('contact_id')
        .eq('list_id', body.listId)
      contactIds = (members ?? []).map((m) => String(m.contact_id))
    } else if (body.audienceMode === 'tag' && body.tagIds && body.tagIds.length > 0) {
      const { data: tagRows } = await supabase
        .from('contact_tags')
        .select('contact_id')
        .in('tag_id', body.tagIds)
      contactIds = Array.from(new Set((tagRows ?? []).map((r) => String(r.contact_id))))
    } else {
      let cQuery = supabase
        .from('contacts')
        .select('id, lead_stage')
        .eq('account_id', accountId)
        .eq('opted_out', false)
        .limit(1000)

      if (body.audienceMode === 'segment' && body.segmentId) {
        const { data: seg } = await supabase
          .from('contact_segments')
          .select('filter_config')
          .eq('id', body.segmentId)
          .maybeSingle()
        const cfg = (seg?.filter_config ?? {}) as { lead_stage?: string; ctwa_only?: boolean }
        if (cfg.lead_stage) cQuery = cQuery.eq('lead_stage', cfg.lead_stage)
        if (cfg.ctwa_only) cQuery = cQuery.not('ctwa_clid', 'is', null)
      }
      const { data: contacts } = await cQuery
      contactIds = (contacts ?? []).map((c) => String(c.id))
    }

    if (contactIds.length === 0) {
      return NextResponse.json(
        { error: 'No eligible opted-in contacts matched this audience' },
        { status: 400 },
      )
    }

    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt).toISOString() : null
    const isScheduled = Boolean(scheduledAt && new Date(scheduledAt).getTime() > Date.now() + 30_000)

    const abVariants = [{ template_name: templateName, template_language: body.templateLanguage || 'en', weight: 50 }]
    if (body.abVariantTemplateName && body.abVariantTemplateName !== templateName) {
      abVariants.push({
        template_name: body.abVariantTemplateName,
        template_language: body.templateLanguage || 'en',
        weight: 50,
      })
    }

    const { data: created, error: bErr } = await supabase
      .from('broadcasts')
      .insert({
        account_id: accountId,
        user_id: userId,
        name: body.agentName?.trim() || `AI Campaign: ${(body.goal || templateName).slice(0, 48)}`,
        template_name: templateName,
        template_language: body.templateLanguage || 'en',
        campaign_kind: 'campaign_agent',
        agent_goal: body.goal?.trim() || null,
        ab_variants: abVariants,
        followup_config: {
          enabled: Boolean(body.followupEnabled),
          delay_hours: body.followupHours ?? 6,
          message_text: body.followupMessage ?? '',
        },
        send_settings: {
          skip_opted_out: true,
          auto_retry_failed: body.autoRetryEnabled !== false,
        },
        use_mm_lite_api: Boolean(body.useMmLite),
        status: isScheduled ? 'scheduled' : 'sending',
        scheduled_at: scheduledAt,
        total_recipients: contactIds.length,
      })
      .select()
      .single()

    if (bErr || !created) {
      return NextResponse.json({ error: bErr?.message ?? 'Failed to create campaign' }, { status: 500 })
    }

    const recipientRows = contactIds.map((cid, idx) => ({
      broadcast_id: created.id,
      contact_id: cid,
      status: 'pending',
      variant_index: abVariants.length > 1 ? idx % abVariants.length : 0,
    }))
    await supabase.from('broadcast_recipients').insert(recipientRows)

    if (!isScheduled) {
      const claimed = await claimBroadcastDelivery(supabase, accountId, created.id)
      if (claimed) {
        try {
          const plan = await planBroadcastResume(supabase, accountId, created.id, 'pending')
          await markBroadcastSending(supabase, created.id)
          after(async () => {
            try {
              await deliverBroadcast(supabase, plan.plan)
            } finally {
              await releaseBroadcastDelivery(supabase, created.id)
            }
          })
        } catch (err) {
          await releaseBroadcastDelivery(supabase, created.id)
          console.error('[campaign-agent] dispatch error:', err)
        }
      }
    }

    return NextResponse.json({ broadcast: created }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
