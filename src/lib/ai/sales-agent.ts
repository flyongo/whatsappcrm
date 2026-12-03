import type { SupabaseClient } from '@supabase/supabase-js'
import { generateReply } from './generate'
import { generateBestEnsembleReply } from './ensemble'
import { generateOpenAiCompatible } from './providers/openai-compatible'
import { buildSystemPrompt, HANDOFF_SENTINEL, aiRequestTimeoutMs } from './defaults'
import type { AiConfig, AiUsage, ChatMessage, GenerateResult } from './types'
import type { AiSalesAgentRow, CrmConnectorRow } from '@/lib/connectors/types'
import { decryptCrmSecrets, syncEventToExternalConnectors } from '@/lib/connectors/crm-connectors'
import { runLiveWebSearch } from '@/lib/connectors/search-providers'
import { negotiateBestNetFare, searchFlights } from '@/lib/travel/flight-providers'
import { createTravelBooking } from '@/lib/travel/bookings'
import type { FlightOfferSummary } from '@/lib/travel/types'

export type AgentActionCommand =
  | {
      tool: 'qualify_lead'
      data?: Record<string, unknown>
      lead_score?: number
    }
  | {
      tool: 'search_flights'
      origin: string
      destination: string
      departure_date: string
      passengers?: number
    }
  | {
      tool: 'negotiate_fare'
      origin: string
      destination: string
      departure_date: string
      quoted_price: number
      airline?: string
      flight_number?: string
      currency?: string
      passengers?: number
    }
  | {
      tool: 'search_tours'
      query: string
    }
  | {
      tool: 'search_web'
      query: string
      url?: string
    }
  | {
      tool: 'create_booking'
      booking_type?: 'flight' | 'tour_package'
      origin?: string
      destination?: string
      departure_date?: string
      passengers?: number
      total_amount: number
      currency?: string
      airline?: string
      flight_number?: string
      tour_package_id?: string
    }

const ACTION_BLOCK_REGEX = /\[\[ACTION:(\{[\s\S]*?\})\]\]/g

export function computeLeadStage(
  score: number,
): 'new' | 'qualifying' | 'qualified' | 'hot' {
  if (score >= 75) return 'hot'
  if (score >= 45) return 'qualified'
  if (score >= 15) return 'qualifying'
  return 'new'
}

export function parseActionsFromAgentOutput(rawText: string): AgentActionCommand[] {
  const actions: AgentActionCommand[] = []
  if (!rawText) return actions
  let match: RegExpExecArray | null
  const regex = new RegExp(ACTION_BLOCK_REGEX.source, 'g')
  while ((match = regex.exec(rawText)) !== null) {
    try {
      const parsed = JSON.parse(match[1]) as Record<string, unknown>
      if (parsed && typeof parsed.tool === 'string') {
        actions.push(parsed as unknown as AgentActionCommand)
      }
    } catch {
      // Ignore malformed JSON tool markers emitted by the model.
    }
  }
  return actions
}

export function stripAgentActions(rawText: string): string {
  return rawText
    .replace(ACTION_BLOCK_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function buildSalesAgentSystemPromptAddon(
  agent: AiSalesAgentRow,
  currentQualData: Record<string, unknown>,
): string {
  const missingFields = (agent.qualification_fields ?? [])
    .filter((f) => {
      const v = currentQualData[f.key]
      return v === undefined || v === null || v === ''
    })
    .map((f) => `${f.key} (${f.label}${f.required ? ', required' : ''})`)

  const knownJson = JSON.stringify(currentQualData ?? {})
  const allowedTools = agent.allowed_tools ?? []

  const toolLines: string[] = [
    '- Qualify & score lead whenever the user shares route, dates, budget, group size, name, or intent:',
    '  [[ACTION:{"tool":"qualify_lead","data":{"destination":"Dubai","travel_date":"2026-12-20","passengers":2,"budget":"1L INR"},"lead_score":65}]]',
  ]
  if (allowedTools.includes('flight_search')) {
    toolLines.push(
      '- Fetch live quoted flight fares when route (3-letter IATA) & YYYY-MM-DD date are known:',
      '  [[ACTION:{"tool":"search_flights","origin":"DEL","destination":"DXB","departure_date":"2026-12-20","passengers":1}]]',
    )
  }
  if (allowedTools.includes('negotiate_fare')) {
    toolLines.push(
      '- Negotiate lowest net B2B fare if customer asks for discount or cheaper option:',
      '  [[ACTION:{"tool":"negotiate_fare","origin":"DEL","destination":"DXB","departure_date":"2026-12-20","quoted_price":22000,"airline":"AI","flight_number":"AI-995","passengers":1}]]',
    )
  }
  if (allowedTools.includes('tour_catalog')) {
    toolLines.push(
      '- Search internal tour packages catalog:',
      '  [[ACTION:{"tool":"search_tours","query":"Dubai"}]]',
    )
  }
  if (allowedTools.includes('search_web')) {
    toolLines.push(
      '- Search live web / open-source Search RAG for visas, weather, hotel guidelines, or policies:',
      '  [[ACTION:{"tool":"search_web","query":"Dubai tourist visa rules Indian citizens 2026"}]]',
    )
  }
  if (allowedTools.includes('create_booking')) {
    toolLines.push(
      '- Create booking + payment link ONLY after customer explicitly confirms they want to book:',
      '  [[ACTION:{"tool":"create_booking","booking_type":"flight","origin":"DEL","destination":"DXB","departure_date":"2026-12-20","passengers":1,"total_amount":20500,"currency":"INR","airline":"AI","flight_number":"AI-995"}]]',
    )
  }

  return [
    `AI SALES AGENT PERSONA: ${agent.name} (Role: ${agent.role_type}, Tone: ${agent.tone})`,
    `PRIMARY GOAL: ${agent.goal_prompt}`,
    `MULTILINGUAL RULE: Detect the customer's language/script (Hindi, Hinglish, English, Tamil, Arabic, Bengali, etc.) and always reply naturally in their language with high-converting, respectful hospitality.`,
    `CURRENTLY KNOWN LEAD TRAITS: ${knownJson}`,
    missingFields.length > 0
      ? `STILL NEEDED TRAITS (ask politely max 1-2 per turn): ${missingFields.join('; ')}`
      : 'All qualification traits collected! Guide the customer toward choosing an offer or completing payment.',
    `INTERNAL TOOL CALLING PROTOCOL: You may include internal [[ACTION:{...}]] tags ONLY when invoking a live backend lookup or updating lead score. They are stripped before the customer sees your message.\n${toolLines.join('\n')}`,
  ].join('\n')
}

async function loadActiveSalesAgent(
  db: SupabaseClient,
  accountId: string,
  preferredAgentId?: string | null,
): Promise<AiSalesAgentRow | null> {
  try {
    if (preferredAgentId) {
      const { data } = await db
        .from('ai_sales_agents')
        .select('*')
        .eq('account_id', accountId)
        .eq('id', preferredAgentId)
        .eq('is_active', true)
        .maybeSingle()
      if (data) return data as AiSalesAgentRow
    }

    const { data: defRows } = await db
      .from('ai_sales_agents')
      .select('*')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true })
      .limit(1)

    if (Array.isArray(defRows) && defRows.length > 0) {
      return defRows[0] as AiSalesAgentRow
    }
    return null
  } catch {
    return null
  }
}

async function generateReplyWithFallback(
  db: SupabaseClient,
  accountId: string,
  args: { config: AiConfig; systemPrompt: string; messages: ChatMessage[] },
): Promise<{ res: GenerateResult; provider: string; model: string }> {
  try {
    const ensemble = await generateBestEnsembleReply({
      db,
      accountId,
      fallbackConfig: args.config,
      systemPrompt: args.systemPrompt,
      messages: args.messages,
    })
    return {
      res: {
        text: ensemble.text,
        handoff: ensemble.handoff,
        usage: ensemble.usage,
      },
      provider: ensemble.winner.provider,
      model: ensemble.winner.model,
    }
  } catch (primaryErr) {
    try {
      const res = await generateReply(args)
      return { res, provider: args.config.provider, model: args.config.model }
    } catch {
      // Continue to legacy connector fallback loop below
    }
    let fallbackRows: CrmConnectorRow[] = []
    try {
      const { data } = await db
        .from('crm_connectors')
        .select('*')
        .eq('account_id', accountId)
        .eq('category', 'llm_fallback')
        .eq('is_active', true)
        .order('created_at', { ascending: true })
      fallbackRows = (data ?? []) as CrmConnectorRow[]
    } catch {
      fallbackRows = []
    }

    for (const conn of fallbackRows) {
      const secrets = decryptCrmSecrets(conn)
      const cfg = conn.config ?? {}
      const baseUrl = String(cfg.base_url ?? '').trim()
      const model = String(cfg.model ?? '').trim()
      if (!model) continue
      try {
        const out = await generateOpenAiCompatible({
          apiKey: secrets.api_key || 'local-open-source',
          model,
          baseUrl: baseUrl || undefined,
          systemPrompt: args.systemPrompt,
          messages: args.messages,
          timeoutMs: aiRequestTimeoutMs(),
        })
        const handoff = out.text.includes(HANDOFF_SENTINEL)
        const text = handoff
          ? out.text.replaceAll(HANDOFF_SENTINEL, '').trim()
          : out.text.trim()
        return {
          res: { text, handoff, usage: out.usage },
          provider: conn.provider,
          model,
        }
      } catch (fallbackErr) {
        console.warn(`[ai sales-agent] fallback LLM ${conn.provider} failed:`, fallbackErr)
      }
    }

    throw primaryErr
  }
}

function mergeUsage(a: AiUsage | null, b: AiUsage | null): AiUsage | null {
  if (!a) return b
  if (!b) return a
  return {
    promptTokens: a.promptTokens + b.promptTokens,
    completionTokens: a.completionTokens + b.completionTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  }
}

async function executeAgentAction(
  db: SupabaseClient,
  accountId: string,
  agent: AiSalesAgentRow,
  action: AgentActionCommand,
  ctx: {
    contactId: string
    conversationId: string
    qualData: Record<string, unknown>
    leadScore: number
  },
): Promise<{
  observation: string | null
  qualData: Record<string, unknown>
  leadScore: number
  needsSecondTurn: boolean
}> {
  let qualData = { ...ctx.qualData }
  let leadScore = ctx.leadScore
  const allowed = agent.allowed_tools ?? []

  if (action.tool === 'qualify_lead') {
    qualData = { ...qualData, ...(action.data ?? {}) }
    if (typeof action.lead_score === 'number' && Number.isFinite(action.lead_score)) {
      leadScore = Math.max(leadScore, Math.min(100, Math.round(action.lead_score)))
    }
    const stage = computeLeadStage(leadScore)
    await db
      .from('contacts')
      .update({
        lead_score: leadScore,
        lead_stage: stage,
        qualification_data: qualData,
      })
      .eq('id', ctx.contactId)
    await db
      .from('conversations')
      .update({
        active_ai_agent_id: agent.id,
        ai_collected_data: qualData,
        ai_lead_score: leadScore,
      })
      .eq('id', ctx.conversationId)

    if (agent.auto_sync_crm && leadScore >= agent.hot_lead_threshold) {
      const { data: contactRow } = await db
        .from('contacts')
        .select('name, phone, email')
        .eq('id', ctx.contactId)
        .maybeSingle()
      void syncEventToExternalConnectors(db, accountId, 'lead.qualified', {
        contactId: ctx.contactId,
        conversationId: ctx.conversationId,
        name: (contactRow as { name?: string | null } | null)?.name ?? null,
        phone: (contactRow as { phone?: string | null } | null)?.phone ?? null,
        email: (contactRow as { email?: string | null } | null)?.email ?? null,
        leadScore,
        leadStage: stage,
        qualificationData: qualData,
      })
    }

    return { observation: null, qualData, leadScore, needsSecondTurn: false }
  }

  if (action.tool === 'search_flights' && allowed.includes('flight_search')) {
    const res = await searchFlights(db, accountId, {
      origin: action.origin,
      destination: action.destination,
      departure_date: action.departure_date,
      passengers: action.passengers ?? 1,
      fare_mode: 'quoted',
    })
    if (res.offers.length === 0) {
      return {
        observation: `Flight Search (${action.origin}->${action.destination} on ${action.departure_date}): No live API offers returned (mode: ${res.mode}). Offer manual quote assistance or collect flexible dates.`,
        qualData,
        leadScore,
        needsSecondTurn: true,
      }
    }
    const lines = res.offers.slice(0, 5).map((o, i) => {
      const dep = o.departure_at.slice(11, 16) || o.departure_at
      return `${i + 1}. ${o.airline} ${o.flight_number} | Dep ${dep} | Stops: ${o.stops} | Quoted Fare: ${o.currency} ${Math.round(o.total_price)}`
    })
    return {
      observation: `Live Flight Offers (${action.origin}->${action.destination}, ${action.departure_date}):\n${lines.join('\n')}`,
      qualData,
      leadScore: Math.max(leadScore, 55),
      needsSecondTurn: true,
    }
  }

  if (action.tool === 'negotiate_fare' && allowed.includes('negotiate_fare')) {
    const dummyOffer: FlightOfferSummary = {
      id: 'quoted-ref',
      provider: 'custom_rest',
      airline: action.airline || 'Airline',
      airline_code: action.airline || '',
      flight_number: action.flight_number || 'FLT',
      origin: action.origin.toUpperCase(),
      destination: action.destination.toUpperCase(),
      departure_at: `${action.departure_date}T09:00:00`,
      arrival_at: `${action.departure_date}T12:00:00`,
      duration: '180m',
      stops: 0,
      cabin_class: 'economy',
      currency: action.currency || 'INR',
      base_price: action.quoted_price,
      total_price: action.quoted_price,
      fare_tier: 'regular',
    }
    const neg = await negotiateBestNetFare(db, accountId, {
      quotedOffer: dummyOffer,
      departure_date: action.departure_date,
      passengers: action.passengers ?? 1,
    })
    if (!neg.outcome) {
      return {
        observation: `Net Fare Negotiation (${action.origin}->${action.destination}): Checked ${neg.checked_connectors} B2B suppliers, no lower net fare returned right now. Mention that our Travel Desk team can apply a manual corporate/partner check if needed.`,
        qualData,
        leadScore: Math.max(leadScore, 65),
        needsSecondTurn: true,
      }
    }
    return {
      observation: `Best Negotiated Net Offer: ${neg.outcome.bestNetOffer.currency} ${Math.round(neg.outcome.negotiatedPrice)} (Saved ${neg.outcome.bestNetOffer.currency} ${Math.round(neg.outcome.savings)} vs quoted fare via ${neg.outcome.supplierConnectorName || neg.outcome.supplierProvider}).`,
      qualData,
      leadScore: Math.max(leadScore, 75),
      needsSecondTurn: true,
    }
  }

  if (action.tool === 'search_tours' && allowed.includes('tour_catalog')) {
    const { data: tours } = await db
      .from('tour_packages')
      .select('id, title, destination, duration_days, duration_nights, base_price, currency, highlights')
      .eq('account_id', accountId)
      .eq('is_active', true)
      .limit(10)

    const q = action.query.trim().toLowerCase()
    const matched = ((tours ?? []) as Array<Record<string, unknown>>)
      .filter(
        (t) =>
          String(t.title ?? '').toLowerCase().includes(q) ||
          String(t.destination ?? '').toLowerCase().includes(q),
      )
      .slice(0, 4)

    const list = matched.length > 0 ? matched : ((tours ?? []) as Array<Record<string, unknown>>).slice(0, 3)
    if (list.length === 0) {
      return {
        observation: `Tour Catalog (${action.query}): No pre-built package matched exactly; offer a custom itinerary quote.`,
        qualData,
        leadScore,
        needsSecondTurn: true,
      }
    }
    const lines = list.map(
      (t) =>
        `- ${t.title} (${t.destination}, ${t.duration_days}D/${t.duration_nights}N): ${t.currency} ${t.base_price} [id:${t.id}]`,
    )
    return {
      observation: `Tour Packages Available:\n${lines.join('\n')}`,
      qualData,
      leadScore: Math.max(leadScore, 55),
      needsSecondTurn: true,
    }
  }

  if (action.tool === 'search_web' && allowed.includes('search_web')) {
    const searchRes = await runLiveWebSearch(db, accountId, action.query, action.url)
    if (searchRes.results.length === 0) {
      return {
        observation: `Web Search (${searchRes.provider}) for "${action.query}": No snippets found.`,
        qualData,
        leadScore,
        needsSecondTurn: true,
      }
    }
    const snippets = searchRes.results
      .slice(0, 4)
      .map((r) => `- ${r.title}: ${r.snippet.slice(0, 220)} (${r.url})`)
    return {
      observation: `Live Web Search (${searchRes.provider}):\n${snippets.join('\n')}`,
      qualData,
      leadScore,
      needsSecondTurn: true,
    }
  }

  if (action.tool === 'create_booking' && allowed.includes('create_booking')) {
    const booking = await createTravelBooking(db, accountId, {
      booking_type: action.booking_type === 'tour_package' ? 'tour' : 'flight',
      source: 'whatsapp_flow',
      contact_id: ctx.contactId,
      conversation_id: ctx.conversationId,
      origin: action.origin ?? null,
      destination: action.destination ?? null,
      departure_date: action.departure_date ?? null,
      passengers_count: action.passengers ?? 1,
      tour_package_id: action.tour_package_id ?? null,
      total_amount: action.total_amount,
      currency: action.currency ?? 'INR',
      create_payment_link: true,
      create_deal: agent.auto_create_deal,
    })

    await db
      .from('contacts')
      .update({ lead_score: 95, lead_stage: 'hot' })
      .eq('id', ctx.contactId)

    void syncEventToExternalConnectors(db, accountId, 'booking.created', {
      contactId: ctx.contactId,
      conversationId: ctx.conversationId,
      bookingRef: booking.booking_ref,
      amount: booking.total_amount,
      currency: booking.currency,
      leadScore: 95,
      leadStage: 'hot',
    })

    return {
      observation: `Booking Created: Ref ${booking.booking_ref}, Amount ${booking.currency} ${booking.total_amount}, Payment Link: ${booking.payment_link_url || 'UPI / Manual confirmation'}`,
      qualData,
      leadScore: 95,
      needsSecondTurn: true,
    }
  }

  return { observation: null, qualData, leadScore, needsSecondTurn: false }
}

export interface SalesAgentTurnResult extends GenerateResult {
  providerUsed: string
  modelUsed: string
  agentId: string | null
  leadScore: number
}

/**
 * Execute an inbound AI reply turn enriched with an optional Jio Haptik /
 * Interakt-style AI Sales Agent (multi-step tool loop, live flight/tour/search
 * connectors, lead scoring, CRM sync, and open-source LLM fallback).
 */
export async function runSalesAgentTurn(args: {
  db: SupabaseClient
  accountId: string
  conversationId: string
  contactId: string
  config: AiConfig
  knowledge: string[]
  messages: ChatMessage[]
  activeSalesAgentId?: string | null
}): Promise<SalesAgentTurnResult> {
  const { db, accountId, conversationId, contactId, config, knowledge, messages } = args

  const agent = await loadActiveSalesAgent(db, accountId, args.activeSalesAgentId)

  const baseSystemPrompt = buildSystemPrompt({
    userPrompt: config.systemPrompt,
    mode: 'auto_reply',
    knowledge,
  })

  if (!agent) {
    const { res, provider, model } = await generateReplyWithFallback(db, accountId, {
      config,
      systemPrompt: baseSystemPrompt,
      messages,
    })
    return {
      ...res,
      providerUsed: provider,
      modelUsed: model,
      agentId: null,
      leadScore: 0,
    }
  }

  let existingQualData: Record<string, unknown> = {}
  let existingLeadScore = 0
  try {
    const { data: contactRow } = await db
      .from('contacts')
      .select('qualification_data, lead_score')
      .eq('id', contactId)
      .maybeSingle()
    if (contactRow) {
      existingQualData =
        ((contactRow as { qualification_data?: Record<string, unknown> }).qualification_data ?? {})
      existingLeadScore = Number(
        (contactRow as { lead_score?: number }).lead_score ?? 0,
      )
    }
  } catch {
    // Graceful default when contact enrichment columns are absent
  }

  const addon = buildSalesAgentSystemPromptAddon(agent, existingQualData)
  const fullSystemPrompt = `${baseSystemPrompt}\n\n${addon}`

  const round1 = await generateReplyWithFallback(db, accountId, {
    config,
    systemPrompt: fullSystemPrompt,
    messages,
  })

  let totalUsage = round1.res.usage
  let providerUsed = round1.provider
  let modelUsed = round1.model

  if (round1.res.handoff) {
    return {
      text: stripAgentActions(round1.res.text),
      handoff: true,
      usage: totalUsage,
      providerUsed,
      modelUsed,
      agentId: agent.id,
      leadScore: existingLeadScore,
    }
  }

  const actions = parseActionsFromAgentOutput(round1.res.text)
  const observations: string[] = []
  let qualData = existingQualData
  let leadScore = existingLeadScore
  let needsSecondTurn = false

  for (const action of actions) {
    try {
      const outcome = await executeAgentAction(db, accountId, agent, action, {
        contactId,
        conversationId,
        qualData,
        leadScore,
      })
      qualData = outcome.qualData
      leadScore = outcome.leadScore
      if (outcome.observation) observations.push(outcome.observation)
      if (outcome.needsSecondTurn) needsSecondTurn = true
    } catch (err) {
      console.warn(`[ai sales-agent] action ${action.tool} failed:`, err)
    }
  }

  const cleanedRound1Text = stripAgentActions(round1.res.text)

  if (!needsSecondTurn && cleanedRound1Text) {
    return {
      text: cleanedRound1Text,
      handoff: false,
      usage: totalUsage,
      providerUsed,
      modelUsed,
      agentId: agent.id,
      leadScore,
    }
  }

  // Round 2: feed live tool observations back to synthesize final customer message
  const round2Messages: ChatMessage[] = [
    ...messages,
    {
      role: 'assistant',
      content: cleanedRound1Text || 'Checking live details for the customer...',
    },
    {
      role: 'user',
      content: `[INTERNAL TOOL RESULTS - DO NOT MENTION TOOLS OR [[ACTION]] TAGS TO CUSTOMER]\n${observations.join('\n\n')}\n\nNow write the crisp, helpful WhatsApp reply to the customer in their own language with these verified numbers/links.`,
    },
  ]

  const round2 = await generateReplyWithFallback(db, accountId, {
    config,
    systemPrompt: fullSystemPrompt,
    messages: round2Messages,
  })

  totalUsage = mergeUsage(totalUsage, round2.res.usage)
  providerUsed = round2.provider
  modelUsed = round2.model

  return {
    text: stripAgentActions(round2.res.text) || cleanedRound1Text,
    handoff: round2.res.handoff,
    usage: totalUsage,
    providerUsed,
    modelUsed,
    agentId: agent.id,
    leadScore,
  }
}
