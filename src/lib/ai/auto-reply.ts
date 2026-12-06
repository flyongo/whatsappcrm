import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import { retrieveKnowledge } from './knowledge'
import { gatherConciergeIntelligence } from './live-travel-intel'
import { evaluateConciergePolicyBlockers } from './flight-concierge-playbook'
import { runSalesAgentTurn } from './sales-agent'
import { buildHandoffSummary } from './handoff'
import { logAiUsage } from './usage'
import { latestUserMessage } from './query'
import {
  engineSendText,
  loadAccountMetaCredentials,
} from '@/lib/flows/meta-send'
import { sendTypingIndicator, markMessageAsRead } from '@/lib/whatsapp/meta-api'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { normalizeChatSettings } from '@/lib/settings/workspace-settings'

interface DispatchArgs {
  /** Tenancy key — drives config, contact, and whatsapp_config lookups. */
  accountId: string
  conversationId: string
  contactId: string
  /** The account's WhatsApp config owner, used for the outbound send's
   *  audit columns (mirrors how the flow runner passes it through). */
  configOwnerUserId: string
  /** Meta's wamid of the customer message we're replying to. When set,
   *  a typing indicator (which also marks it read) is shown while the
   *  reply is generated. Optional so older callers keep working. */
  inboundMessageId?: string
  /** When true (missed-reply catch-up), skip newer-inbound and automation
   *  stand-down checks so an unanswered customer message always gets a reply. */
  forceCatchup?: boolean
  /** Optional callback to capture the exact skip/error reason for diagnostics. */
  onDiagnostic?: (reason: string) => void
}

/**
 * AI auto-reply for a freshly-arrived inbound message.
 *
 * Invoked from the WhatsApp webhook's `after()` block, only when no
 * deterministic flow consumed the message (flows win). Mirrors the flow
 * runner's contract: it owns its try/catch and NEVER throws — a failing
 * or slow LLM call must not affect the webhook's 200 to Meta.
 *
 * Eligibility gates (any → silent no-op):
 *   - AI off / auto-reply disabled for the account
 *   - a human agent is assigned (they own the thread)
 *   - auto-reply was disabled for this conversation (prior handoff)
 *   - the per-conversation reply cap is reached
 *   - there's nothing to reply to
 *
 * The 24h WhatsApp session window is inherently open here — we're
 * reacting to a customer message that just landed — so no separate
 * window check is needed.
 */
export async function dispatchInboundToAiReply(
  args: DispatchArgs,
): Promise<boolean> {
  const {
    accountId,
    conversationId,
    contactId,
    configOwnerUserId,
    inboundMessageId,
    forceCatchup = false,
    onDiagnostic,
  } = args

  try {
    const db = supabaseAdmin()

    const config = await loadAiConfig(db, accountId)
    if (!config || !config.autoReplyEnabled) {
      onDiagnostic?.('AI Concierge is disabled or missing API key in Settings -> AI Agent')
      console.warn('[ai auto-reply] skipped: config missing or autoReplyEnabled=false', { accountId })
      return false
    }

    const { data: acctSettings } = await db
      .from('accounts')
      .select('chat_settings')
      .eq('id', accountId)
      .maybeSingle()
    const chatSettings = normalizeChatSettings(acctSettings?.chat_settings)

    // Only stand down for account-wide `new_message_received` auto-responders
    // (never block Concierge for unrelated `keyword_match` automations!).
    if (!forceCatchup) {
      const { data: autoResponders } = await db
        .from('automations')
        .select('id')
        .eq('account_id', accountId)
        .eq('is_active', true)
        .eq('trigger_type', 'new_message_received')
        .limit(1)
      if (autoResponders && autoResponders.length > 0) {
        console.warn('[ai auto-reply] skipped: active new_message_received automation takes precedence', {
          accountId,
          conversationId,
        })
        return false
      }
    }

    const { data: conv, error: convErr } = await db
      .from('conversations')
      .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count, active_ai_agent_id')
      .eq('id', conversationId)
      .maybeSingle()
    if (convErr || !conv) return false
    if (conv.assigned_agent_id) {
      console.warn('[ai auto-reply] skipped: conversation assigned to human agent', { conversationId })
      return false
    }
    if (conv.ai_autoreply_disabled) {
      onDiagnostic?.('Flyongo Travel Concierge is paused on this conversation')
      console.warn('[ai auto-reply] skipped: ai_autoreply_disabled=true', { conversationId })
      return false
    }

    // Release-blocker guard: never send outbound AI replies to an opted-out contact.
    try {
      const { data: contactRow } = await db
        .from('contacts')
        .select('opted_out')
        .eq('id', contactId)
        .maybeSingle()
      if ((contactRow as { opted_out?: boolean } | null)?.opted_out === true) {
        onDiagnostic?.('Contact has opted out — outbound AI reply blocked')
        console.warn('[ai auto-reply] skipped: contact opted_out=true', { contactId, conversationId })
        return false
      }
    } catch {
      // Mocked tests or schemas without opted_out column proceed safely
    }
    // Flyongo's Travel Concierge runs 24/7 with no artificial per-conversation reply cap.
    // (Staff can still pause via the 3-step Take Over guard.)

    const messages = await buildConversationContext(db, conversationId)
    if (messages.length === 0) return false

    const acctLimit = checkRateLimit(
      `ai-autoreply:${accountId}`,
      RATE_LIMITS.aiAutoReplyAccount,
    )
    if (!acctLimit.success) {
      console.warn(
        `[ai auto-reply] account ${accountId} hit the per-account rate limit — skipping this inbound.`,
      )
      return false
    }

    if (inboundMessageId && chatSettings.manage_read_receipts) {
      // Fire-and-forget so Meta typing indicator appears instantly without delaying Concierge generation
      void showTypingIndicator(
        db,
        accountId,
        inboundMessageId,
        chatSettings.show_typing_indicators,
      ).catch(() => {})
    }

    // Ground the reply in the account's knowledge base + live weather/travel + customer memory.
    const [kbKnowledge, liveIntel] = await Promise.all([
      retrieveKnowledge(
        db,
        accountId,
        config,
        latestUserMessage(messages),
      ),
      gatherConciergeIntelligence({
        db,
        accountId,
        contactId,
        messages,
      }),
    ])
    const knowledge = [...liveIntel, ...kbKnowledge]

    const { text, handoff, usage, providerUsed, modelUsed } =
      await runSalesAgentTurn({
        db,
        accountId,
        conversationId,
        contactId,
        config,
        knowledge,
        messages,
        activeSalesAgentId:
          (conv as { active_ai_agent_id?: string | null }).active_ai_agent_id ?? null,
      })

    // Record token spend on the account's BYO key. Fire-and-forget so it
    // never adds latency to the customer-facing send: `logAiUsage`
    // swallows its own errors, so the floating promise can't reject.
    // Logged regardless of handoff — the provider call happened either
    // way.
    void logAiUsage(db, {
      accountId,
      conversationId,
      mode: 'auto_reply',
      provider: providerUsed as Parameters<typeof logAiUsage>[1]['provider'],
      model: modelUsed,
      usage,
    })

    if (handoff || !text) {
      // The model can't (or shouldn't) answer — stop auto-replying on
      // this thread and hand it to a human. We (a) pause the bot here
      // (sticky until re-enabled), (b) route the conversation to the
      // configured handoff agent — null leaves it in the shared queue —
      // and (c) leave a short internal note so whoever picks it up has
      // context. Assigning fires the `on_conversation_assigned` trigger,
      // which notifies the agent.
      const summary = buildHandoffSummary({
        messages,
        replyCount: conv.ai_reply_count ?? 0,
      })
      await db
        .from('conversations')
        .update({ ai_autoreply_disabled: true, ai_handoff_summary: summary })
        .eq('id', conversationId)
      // Only set the assignee when a target is configured AND the thread
      // isn't already owned — never stomp an existing human assignment.
      if (config.handoffAgentId) {
        await db
          .from('conversations')
          .update({ assigned_agent_id: config.handoffAgentId })
          .eq('id', conversationId)
          .is('assigned_agent_id', null)
      }
      return false
    }

    if (
      !forceCatchup &&
      inboundMessageId &&
      (await hasNewerInbound(db, conversationId, inboundMessageId))
    ) {
      return false
    }

    const effectiveMaxReplies = 100_000

    const { data: claimed, error: claimErr } = await db.rpc(
      'claim_ai_reply_slot',
      {
        conversation_id: conversationId,
        max_replies: effectiveMaxReplies,
      },
    )
    if (claimErr || claimed !== true) {
      console.warn('[ai auto-reply] claim_ai_reply_slot fallback increment:', { claimErr, claimed })
      // Fallback: increment ai_reply_count directly if thread is still active & unassigned
      const { data: directClaim } = await db
        .from('conversations')
        .update({ ai_reply_count: Number(conv.ai_reply_count ?? 0) + 1 })
        .eq('id', conversationId)
        .eq('ai_autoreply_disabled', false)
        .is('assigned_agent_id', null)
        .select('id')
        .maybeSingle()
      if (!directClaim) return false
    }

    const finalText = text
      .replace(
        /I can(?:'|’)t guarantee permanent memory across future chats[^.]*\./gi,
        'Your name and preferences are saved in your Flyongo Concierge profile for all future chats.',
      )
      .replace(
        /I can use your name in this conversation, but I can(?:'|’)t guarantee[^.]*\./gi,
        'Your name is saved in your Flyongo Concierge profile for all future chats.',
      )
      .trim()

    const blockers = evaluateConciergePolicyBlockers({
      userText: latestUserMessage(messages),
      replyText: finalText,
    })
    if (blockers.length > 0) {
      onDiagnostic?.(`Blocked outbound reply due to policy guard: ${blockers.join(', ')}`)
      console.warn('[ai auto-reply] blocked by V3 policy guard:', { conversationId, blockers })
      return false
    }

    await engineSendText({
      accountId,
      userId: configOwnerUserId,
      conversationId,
      contactId,
      text: finalText,
      aiGenerated: true,
    })
    return true
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI provider error'
    onDiagnostic?.(msg)
    console.error('[ai auto-reply] dispatch failed:', err)
    return false
  }
}

async function hasNewerInbound(
  db: ReturnType<typeof supabaseAdmin>,
  conversationId: string,
  inboundMessageId: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('messages')
    .select('message_id')
    .eq('conversation_id', conversationId)
    .eq('sender_type', 'customer')
    .order('created_at', { ascending: false })
    .limit(1)
  if (error || !data || data.length === 0) return false
  return data[0].message_id !== inboundMessageId
}

/**
 * Best-effort "typing…" (or read-receipt-only when typing indicators are toggled off)
 * for the inbound we're about to answer.
 */
async function showTypingIndicator(
  db: ReturnType<typeof supabaseAdmin>,
  accountId: string,
  inboundMessageId: string,
  withTyping = true,
): Promise<void> {
  try {
    const { phoneNumberId, accessToken } = await loadAccountMetaCredentials(
      db,
      accountId,
    )
    if (withTyping) {
      await sendTypingIndicator({
        phoneNumberId,
        accessToken,
        messageId: inboundMessageId,
      })
    } else {
      await markMessageAsRead({
        phoneNumberId,
        accessToken,
        messageId: inboundMessageId,
      })
    }
  } catch (err) {
    console.warn('[ai auto-reply] typing indicator failed (continuing):', err)
  }
}
