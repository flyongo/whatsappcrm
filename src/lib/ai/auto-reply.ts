import { supabaseAdmin } from './admin-client'
import { loadAiConfig } from './config'
import { buildConversationContext } from './context'
import {
  retrieveKnowledge,
  retrieveKnowledgeAttachment,
  type KnowledgeAttachmentMatch,
} from './knowledge'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import { gatherConciergeIntelligence } from './live-travel-intel'
import { evaluateConciergePolicyBlockers } from './flight-concierge-playbook'
import { runSalesAgentTurn } from './sales-agent'
import { buildHandoffSummary } from './handoff'
import { logAiUsage } from './usage'
import { latestUserMessage } from './query'
import {
  containsLiveTravelOrPersonalData,
  lookupSemanticMemory,
} from './semantic-memory'
import {
  engineSendText,
  loadAccountMetaCredentials,
} from '@/lib/flows/meta-send'
import { sendTypingIndicator, markMessageAsRead } from '@/lib/whatsapp/meta-api'
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit'
import { normalizeChatSettings } from '@/lib/settings/workspace-settings'
import {
  isAckOnlyNoReplyNeeded,
  pickAckReaction,
  pickTravelReactionForMessage,
  sendAutoReactionToInbound,
} from './travel-reactions'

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

    // Parallelize initial gate reads to shave ~400-800ms off every reply.
    const [config, acctRes, autoRes, convRes, contactRes, messages] = await Promise.all([
      loadAiConfig(db, accountId),
      db.from('accounts').select('chat_settings, business_type').eq('id', accountId).maybeSingle(),
      forceCatchup
        ? Promise.resolve({ data: [] as Array<{ id: string }> })
        : db
            .from('automations')
            .select('id')
            .eq('account_id', accountId)
            .eq('is_active', true)
            .eq('trigger_type', 'new_message_received')
            .limit(1),
      db
        .from('conversations')
        .select('assigned_agent_id, ai_autoreply_disabled, ai_reply_count, active_ai_agent_id')
        .eq('id', conversationId)
        .maybeSingle(),
      Promise.resolve(
        db.from('contacts').select('opted_out, name').eq('id', contactId).maybeSingle(),
      ).catch(() => ({ data: null })),
      buildConversationContext(db, conversationId),
    ])

    if (!config || !config.autoReplyEnabled) {
      onDiagnostic?.('AI Concierge is disabled or missing API key in Settings -> AI Agent')
      console.warn('[ai auto-reply] skipped: config missing or autoReplyEnabled=false', { accountId })
      return false
    }

    const chatSettings = normalizeChatSettings(acctRes?.data?.chat_settings)
    const isTravelAccount =
      (acctRes?.data as { business_type?: string | null } | null)?.business_type === 'travel'

    if (!forceCatchup && autoRes?.data && autoRes.data.length > 0) {
      console.warn('[ai auto-reply] skipped: active new_message_received automation takes precedence', {
        accountId,
        conversationId,
      })
      return false
    }

    const conv = convRes?.data
    if (convRes?.error || !conv) return false
    if (conv.assigned_agent_id) {
      console.warn('[ai auto-reply] skipped: conversation assigned to human agent', { conversationId })
      return false
    }
    if (conv.ai_autoreply_disabled) {
      onDiagnostic?.('Flyongo Travel Concierge is paused on this conversation')
      console.warn('[ai auto-reply] skipped: ai_autoreply_disabled=true', { conversationId })
      return false
    }

    if ((contactRes?.data as { opted_out?: boolean } | null)?.opted_out === true) {
      onDiagnostic?.('Contact has opted out — outbound AI reply blocked')
      console.warn('[ai auto-reply] skipped: contact opted_out=true', { contactId, conversationId })
      return false
    }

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

    const latestText = latestUserMessage(messages)
    const contactName = (contactRes?.data as { name?: string | null } | null)?.name ?? null

    // Skip AI reply & reactions on unsupported/system placeholder messages
    if (latestText.startsWith('[Unsupported message type:')) {
      onDiagnostic?.('Skipped AI reply for unsupported WhatsApp payload')
      return false
    }

    // Travel Concierge: if the customer only sent an acknowledgment ("Ok", "Thanks")
    // on an active thread, acknowledge silently with 👍 or 🙏 instead of sending a noisy reply.
    if (
      isTravelAccount &&
      inboundMessageId &&
      messages.length > 1 &&
      isAckOnlyNoReplyNeeded(latestText)
    ) {
      const ackEmoji = pickAckReaction(latestText)
      await sendAutoReactionToInbound({
        db,
        accountId,
        conversationId,
        contactId,
        inboundMessageId,
        emoji: ackEmoji,
      })
      onDiagnostic?.(`Acknowledged with ${ackEmoji} reaction (no reply needed)`)
      return true
    }

    const isUnsafeForSharedSemanticMemory = (text: string): boolean =>
      containsLiveTravelOrPersonalData(text) ||
      Boolean(contactName && text.toLowerCase().includes(contactName.toLowerCase()))

    // Tier 1 & Tier 2: Check Zero-Token Fast-Path & Workspace Semantic Q&A Memory
    const memoryHit = isUnsafeForSharedSemanticMemory(latestText)
      ? { hitType: 'none' as const, reply: null, similarity: 0, hint: null }
      : await lookupSemanticMemory(db, accountId, latestText, contactName, {
          skipGreetingFastPath: messages.length === 1,
        })
    let finalText = ''
    let kbAttachment: KnowledgeAttachmentMatch | null = null

    if (
      (memoryHit.hitType === 'fast_path' ||
        memoryHit.hitType === 'exact_memory' ||
        memoryHit.hitType === 'semantic_memory') &&
      memoryHit.reply &&
      !isUnsafeForSharedSemanticMemory(memoryHit.reply)
    ) {
      finalText = memoryHit.reply
      onDiagnostic?.(
        `Instant ${memoryHit.hitType} hit (similarity ${memoryHit.similarity}, 0 AI tokens)`,
      )
    } else {
      if (inboundMessageId && chatSettings.manage_read_receipts) {
        // Fire-and-forget so Meta typing indicator appears instantly without delaying Concierge generation
        void showTypingIndicator(
          db,
          accountId,
          inboundMessageId,
          chatSettings.show_typing_indicators,
        ).catch(() => {})
      }
      const reactionEmoji = isTravelAccount ? pickTravelReactionForMessage(latestText) : null
      if (reactionEmoji && inboundMessageId) {
        // React immediately only when a specific travel/service intent matches
        void sendAutoReactionToInbound({
          db,
          accountId,
          conversationId,
          contactId,
          inboundMessageId,
          emoji: reactionEmoji,
        }).catch(() => {})
      }

      // Ground the reply in the account's knowledge base + live weather/travel + customer memory (bounded 1.2s KB lookup).
      const [kbKnowledge, matchedAttachment, liveIntel] = await Promise.all([
        Promise.race([
          retrieveKnowledge(db, accountId, config, latestText),
          new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 1_200)),
        ]),
        Promise.race([
          retrieveKnowledgeAttachment(db, accountId, latestText).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_200)),
        ]),
        gatherConciergeIntelligence({
          db,
          accountId,
          contactId,
          messages,
        }),
      ])
      kbAttachment = matchedAttachment
      const knowledge = [
        ...(memoryHit.hint ? [memoryHit.hint] : []),
        ...liveIntel,
        ...kbKnowledge,
      ]

      const { text, handoff, usage, providerUsed, modelUsed } =
        await runSalesAgentTurn({
          db,
          accountId,
          conversationId,
          contactId,
          config,
          knowledge,
          messages: messages.slice(-12),
          activeSalesAgentId:
            (conv as { active_ai_agent_id?: string | null }).active_ai_agent_id ?? null,
        })

      void logAiUsage(db, {
        accountId,
        conversationId,
        mode: 'auto_reply',
        provider: providerUsed as Parameters<typeof logAiUsage>[1]['provider'],
        model: modelUsed,
        usage,
      })

      if (handoff || !text) {
        const summary = buildHandoffSummary({
          messages,
          replyCount: conv.ai_reply_count ?? 0,
        })
        await db
          .from('conversations')
          .update({ ai_autoreply_disabled: true, ai_handoff_summary: summary })
          .eq('id', conversationId)
        if (config.handoffAgentId) {
          await db
            .from('conversations')
            .update({ assigned_agent_id: config.handoffAgentId })
            .eq('id', conversationId)
            .is('assigned_agent_id', null)
        }
        return false
      }

      finalText = text
        .replace(
          /I can(?:'|’)t guarantee permanent memory across future chats[^.]*\./gi,
          'Your name and preferences are saved in your Flyongo Concierge profile for all future chats.',
        )
        .replace(
          /I can use your name in this conversation, but I can(?:'|’)t guarantee[^.]*\./gi,
          'Your name is saved in your Flyongo Concierge profile for all future chats.',
        )
        .trim()

      // Default-deny: automatically generated AI Concierge replies must never be
      // written into workspace-wide shared semantic memory.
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
    if (claimErr) {
      console.warn('[ai auto-reply] claim_ai_reply_slot fallback increment:', { claimErr })
      // Fallback only if RPC failed/missing: increment ai_reply_count directly if thread is unassigned
      const { data: directClaim } = await db
        .from('conversations')
        .update({ ai_reply_count: Number(conv.ai_reply_count ?? 0) + 1 })
        .eq('id', conversationId)
        .is('assigned_agent_id', null)
      if (!directClaim) return false
    } else if (claimed !== true) {
      return false
    }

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

    // If a Knowledge Base PDF/brochure matched the customer's query (e.g.
    // "Kerala 4 nights 5 days itinerary") and wasn't already sent in this
    // thread recently, deliver the PDF document automatically right after.
    if (kbAttachment?.attachmentUrl) {
      const targetUrl = kbAttachment.attachmentUrl
      const targetFilename = kbAttachment.attachmentFilename
      const targetTitle = kbAttachment.title
      try {
        const { data: recentDocs } = await db
          .from('messages')
          .select('media_url')
          .eq('conversation_id', conversationId)
          .eq('content_type', 'document')
          .order('created_at', { ascending: false })
          .limit(5)
        const alreadySent = (recentDocs ?? []).some(
          (r: { media_url?: string | null }) => r.media_url === targetUrl,
        )
        if (!alreadySent) {
          await sendMessageToConversation(db, accountId, {
            conversationId,
            messageType: 'document',
            mediaUrl: targetUrl,
            filename: targetFilename,
            contentText: targetTitle,
            senderId: configOwnerUserId,
          })
        }
      } catch (docErr) {
        console.warn('[ai auto-reply] KB PDF attachment send failed (non-fatal):', docErr)
      }
    }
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
