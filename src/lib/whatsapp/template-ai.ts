import type { SupabaseClient } from '@supabase/supabase-js'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { generateOpenAiCompatible } from '@/lib/ai/providers/openai-compatible'
import { aiRequestTimeoutMs } from '@/lib/ai/defaults'
import { decryptCrmSecrets } from '@/lib/connectors/crm-connectors'
import type { CrmConnectorRow } from '@/lib/connectors/types'
import { runLiveWebSearch, type SearchResultSnippet } from '@/lib/connectors/search-providers'
import type { MessageTemplate, TemplateButton, TemplateSampleValues } from '@/types'
import { extractTemplateVariables, validateTemplatePayload } from './template-validators'

export interface TemplateAuditReport {
  overall_score: number
  compliance_score: number
  engagement_score: number
  approval_probability: 'High' | 'Medium' | 'Risky'
  predicted_read_rate: string
  predicted_reply_rate: string
  category_recommendation: MessageTemplate['category']
  risks: string[]
  india_tips: string[]
  highlights: string[]
  variable_count: number
}

export interface TemplateDraftProposal {
  name: string
  category: MessageTemplate['category']
  language: string
  header_type?: MessageTemplate['header_type']
  header_content?: string
  body_text: string
  footer_text?: string
  buttons: TemplateButton[]
  sample_values: TemplateSampleValues
}

export interface TemplateAiAssistResponse {
  audit: TemplateAuditReport
  proposal?: TemplateDraftProposal
  ai_notes?: string[]
  ai_powered: boolean
  ai_provider?: string
  search_insights?: SearchResultSnippet[]
  search_provider?: string
}

const PROMO_KEYWORDS = [
  'discount',
  'offer',
  'sale',
  '% off',
  'limited time',
  'flash',
  'coupon',
  'book now',
  'hurry',
  'best price',
  'lowest fare',
  'cashback',
  'flat ',
  'save ₹',
  'save inr',
  'special deal',
]

const SHORTENER_DOMAINS = [
  'bit.ly/',
  'tinyurl.com/',
  't.co/',
  'goo.gl/',
  'rb.gy/',
  'cutt.ly/',
  'is.gd/',
]

/**
 * Deterministic Meta Cloud API v27.0 + India WhatsApp policy & engagement scorer.
 * Runs synchronously without any network calls so tests and live previews can score instantly.
 */
export function auditTemplateDesign(input: {
  name?: string
  category: MessageTemplate['category']
  language?: string
  header_type?: MessageTemplate['header_type']
  header_content?: string
  body_text: string
  footer_text?: string
  buttons?: TemplateButton[]
  sample_values?: TemplateSampleValues
}): TemplateAuditReport {
  const body = (input.body_text ?? '').trim()
  const footer = (input.footer_text ?? '').trim()
  const headerText = (input.header_content ?? '').trim()
  const buttons = input.buttons ?? []
  const vars = extractTemplateVariables(body)

  let compliance = 95
  let engagement = 70
  const risks: string[] = []
  const indiaTips: string[] = []
  const highlights: string[] = []

  if (!body) {
    return {
      overall_score: 0,
      compliance_score: 0,
      engagement_score: 0,
      approval_probability: 'Risky',
      predicted_read_rate: '0%',
      predicted_reply_rate: '0%',
      category_recommendation: input.category,
      risks: ['Message body cannot be empty.'],
      india_tips: [],
      highlights: [],
      variable_count: 0,
    }
  }

  // 1. Variable placement & ratio
  if (/^\s*\{\{[A-Za-z0-9_]+\}\}/.test(body)) {
    compliance -= 20
    risks.push('Body starts directly with a variable — Meta rejects templates beginning with {{1}}.')
  }
  if (/\{\{[A-Za-z0-9_]+\}\}\s*$/.test(body)) {
    compliance -= 16
    risks.push('Body ends directly with a variable — add closing words or punctuation after {{N}}.')
  }
  const wordCount = body.split(/\s+/).filter(Boolean).length
  if (vars.length > 0 && wordCount < vars.length * 4) {
    compliance -= 15
    risks.push(
      `Too many variables (${vars.length}) relative to static words (${wordCount}) — keep at least ~4 fixed words per variable.`,
    )
  }

  // 2. Category alignment (Marketing vs Utility under Meta India pricing/routing)
  const lowerAll = `${headerText} ${body} ${footer}`.toLowerCase()
  const matchedPromo = PROMO_KEYWORDS.filter((kw) => lowerAll.includes(kw))
  let categoryRec: MessageTemplate['category'] = input.category
  if (input.category === 'Utility' && matchedPromo.length > 0) {
    compliance -= 25
    categoryRec = 'Marketing'
    risks.push(
      `Detected promotional keywords ("${matchedPromo.slice(0, 3).join('", "')}") inside a Utility template — Meta v27 auto-reclassifies or rejects this.`,
    )
  } else if (input.category === 'Authentication' && vars.length === 0) {
    compliance -= 20
    risks.push('Authentication templates should include an OTP code variable {{1}}.')
  }

  // 3. URL shorteners & suspicious links
  const allUrls = [
    body,
    ...buttons.map((b) => (b.type === 'URL' ? b.url : '')),
  ]
    .join(' ')
    .toLowerCase()
  if (SHORTENER_DOMAINS.some((d) => allUrls.includes(d))) {
    compliance -= 22
    risks.push('Shortened links (bit.ly / tinyurl / rb.gy) trigger Meta spam rejections; use your full verified domain.')
  }

  // 4. Aggressive CAPS / exclamation marks
  const alphaChars = body.replace(/[^A-Za-z]/g, '')
  const upperChars = body.replace(/[^A-Z]/g, '')
  if (alphaChars.length >= 20 && upperChars.length / alphaChars.length > 0.35) {
    compliance -= 12
    engagement -= 10
    risks.push('High uppercase ratio (>35%) looks spammy to Meta reviewers and Indian users.')
  }
  if (/!{2,}/.test(body)) {
    compliance -= 8
    risks.push('Avoid repeated exclamation marks (!! / !!!).')
  }

  // 5. Validation check with official validator (if sample values provided)
  try {
    validateTemplatePayload({
      name: input.name || 'preview_template',
      category: input.category,
      language: input.language || 'en',
      header_type: input.header_type,
      header_content: input.header_content,
      header_handle:
        input.header_type && input.header_type !== 'text'
          ? 'draft_media_handle_preview'
          : undefined,
      body_text: body,
      footer_text: footer || undefined,
      buttons,
      sample_values: input.sample_values ?? {
        body: vars.map((_, idx) => `Sample${idx + 1}`),
        header: headerText && extractTemplateVariables(headerText).length > 0 ? ['Deal'] : undefined,
      },
    })
    highlights.push('Passes Meta v27 structural & length constraints.')
  } catch (err) {
    compliance -= 15
    risks.push(err instanceof Error ? err.message : 'Structural check warning')
  }

  // 6. Engagement & scannability scoring
  if (body.length >= 90 && body.length <= 420) {
    engagement += 12
    highlights.push('Concise 90–420 char mobile length fits above the fold without truncation.')
  } else if (body.length > 650) {
    engagement -= 12
    indiaTips.push('Long templates (>650 chars) reduce WhatsApp mobile read completion in India; aim for 150–400 chars.')
  }

  if (/\n/.test(body)) {
    engagement += 6
    highlights.push('Line breaks / scannable layout improves readability.')
  }

  if (input.header_type === 'image' || input.header_type === 'video' || input.header_type === 'document') {
    engagement += 8
    highlights.push(`Visual ${input.header_type.toUpperCase()} header lifts open-to-click engagement.`)
  }

  if (buttons.length > 0) {
    engagement += 10
    highlights.push(`${buttons.length} interactive button(s) make tapping easier than typing.`)
    if (buttons.some((b) => b.type === 'QUICK_REPLY')) {
      engagement += 5
    }
  } else if (input.category === 'Marketing') {
    engagement -= 10
    indiaTips.push('Add Quick Reply or Visit Website CTA buttons — templates with tap buttons get ~2x more replies in India.')
  }

  // 7. India-specific best practices (Frequency Capping, INR clarity, Opt-out)
  if (/₹|\binr\b/i.test(body)) {
    engagement += 4
    highlights.push('Uses Indian Rupee (₹ / INR) pricing for immediate clarity.')
  }

  if (input.category === 'Marketing') {
    const hasOptOut = /\b(stop|opt[- ]?out|unsubscribe)\b/i.test(`${body} ${footer}`)
    if (!hasOptOut) {
      compliance -= 7
      indiaTips.push(
        'Include an opt-out footer ("Reply STOP to opt out") to prevent user blocks under Meta India per-user marketing frequency caps.',
      )
    } else {
      highlights.push('Clear STOP opt-out keeps quality rating GREEN and reduces block reports.')
    }
    indiaTips.push(
      'Route high-volume India promos via Marketing Messages (MM Lite) API or segment active 30-day responders first to avoid 131026 throttling.',
    )
  }

  compliance = Math.max(5, Math.min(100, compliance))
  engagement = Math.max(5, Math.min(100, engagement))
  const overall = Math.round(compliance * 0.58 + engagement * 0.42)

  const approvalProbability: 'High' | 'Medium' | 'Risky' =
    compliance >= 82 ? 'High' : compliance >= 60 ? 'Medium' : 'Risky'

  let predictedRead = '58% – 70%'
  let predictedReply = '8% – 14%'
  if (input.category === 'Utility' || input.category === 'Authentication') {
    predictedRead = overall >= 80 ? '84% – 94%' : '70% – 82%'
    predictedReply = buttons.length > 0 ? '18% – 28%' : '6% – 12%'
  } else {
    if (overall >= 85) {
      predictedRead = '72% – 83%'
      predictedReply = '20% – 30%'
    } else if (overall >= 68) {
      predictedRead = '58% – 70%'
      predictedReply = '11% – 18%'
    } else {
      predictedRead = '35% – 52%'
      predictedReply = '3% – 8%'
    }
  }

  return {
    overall_score: overall,
    compliance_score: compliance,
    engagement_score: engagement,
    approval_probability: approvalProbability,
    predicted_read_rate: predictedRead,
    predicted_reply_rate: predictedReply,
    category_recommendation: categoryRec,
    risks,
    india_tips: indiaTips,
    highlights,
    variable_count: vars.length,
  }
}

async function runPromptWithAccountAi(
  db: SupabaseClient,
  accountId: string,
  systemPrompt: string,
  userPrompt: string,
): Promise<{ text: string; provider: string } | null> {
  const cfg = await loadInternalAiConfig(db, accountId).catch(() => null)
  if (cfg) {
    try {
      const res = await generateReply({
        config: cfg,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
      })
      if (res.text?.trim()) return { text: res.text, provider: `${cfg.provider}:${cfg.model}` }
    } catch (err) {
      console.warn('[template-ai] primary AI failed, checking fallbacks:', err)
    }
  }

  const { data: fallbackRows } = await db
    .from('crm_connectors')
    .select('*')
    .eq('account_id', accountId)
    .eq('category', 'llm_fallback')
    .eq('is_active', true)
    .limit(3)

  for (const conn of (fallbackRows ?? []) as CrmConnectorRow[]) {
    const secrets = decryptCrmSecrets(conn)
    const baseUrl = String(conn.config?.base_url ?? '').trim()
    const model = String(conn.config?.model ?? '').trim()
    if (!model) continue
    try {
      const out = await generateOpenAiCompatible({
        apiKey: secrets.api_key || 'local-open-source',
        model,
        baseUrl: baseUrl || undefined,
        systemPrompt,
        messages: [{ role: 'user', content: userPrompt }],
        timeoutMs: aiRequestTimeoutMs(),
      })
      if (out.text?.trim()) return { text: out.text, provider: `${conn.provider}:${model}` }
    } catch {
      // try next
    }
  }
  return null
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const match = raw.match(/\{[\s\S]*\}/)
  if (!match) return null
  try {
    return JSON.parse(match[0]) as Record<string, unknown>
  } catch {
    return null
  }
}

function sanitizeTemplateName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return (clean || 'flyongo_promo_v1').slice(0, 120)
}

export type TemplateAiStyle = 'normal' | 'poetic' | 'exciting' | 'funny'
export type TemplateAiOptimizeFor = 'click_rate' | 'reply_rate'

export async function generateOrReviewTemplateWithAi(
  db: SupabaseClient,
  accountId: string,
  input: {
    mode: 'design' | 'score'
    prompt?: string
    category?: MessageTemplate['category']
    language?: string
    style?: TemplateAiStyle
    optimizeFor?: TemplateAiOptimizeFor
    includeSearch?: boolean
    searchQuery?: string
    template?: {
      name?: string
      category: MessageTemplate['category']
      language?: string
      header_type?: MessageTemplate['header_type']
      header_content?: string
      body_text: string
      footer_text?: string
      buttons?: TemplateButton[]
      sample_values?: TemplateSampleValues
    }
  },
): Promise<TemplateAiAssistResponse> {
  let searchInsights: SearchResultSnippet[] | undefined
  let searchProvider: string | undefined

  if (input.includeSearch) {
    const query =
      input.searchQuery?.trim() ||
      input.prompt?.trim() ||
      input.template?.body_text?.slice(0, 120) ||
      'India travel WhatsApp trends'
    try {
      const searchRes = await runLiveWebSearch(db, accountId, query)
      searchInsights = searchRes.results.slice(0, 4)
      searchProvider = searchRes.provider
    } catch {
      searchInsights = []
    }
  }

  const baseTemplate = input.template ?? {
    name: 'flyongo_template_v1',
    category: input.category ?? 'Marketing',
    language: input.language ?? 'en',
    body_text: '',
    buttons: [],
  }

  const localAudit = auditTemplateDesign(baseTemplate)

  const searchContextBlock =
    searchInsights && searchInsights.length > 0
      ? `\nVERIFIED LIVE WEB SEARCH POINTS (${searchProvider}):\n${searchInsights
          .map((s) => `- ${s.title}: ${s.snippet.slice(0, 180)}`)
          .join('\n')}`
      : ''

  const systemPrompt = `You are a Meta WhatsApp Business Platform (Graph API v27.0) & Indian D2C/Travel Conversion Expert.
Return STRICT VALID JSON ONLY (no markdown fences) with this exact schema:
{
  "name": "lowercase_underscore_name",
  "category": "Marketing" | "Utility" | "Authentication",
  "language": "${input.language || baseTemplate.language || 'en'}",
  "header_type": "text" | "none",
  "header_content": "Short <=60 char header if text, else empty string",
  "body_text": "WhatsApp body <=1024 chars using positional {{1}}, {{2}} variables, never starting or ending with a variable, formatted cleanly for Indian mobile readers with ₹ pricing when relevant.",
  "footer_text": "Reply STOP to opt out (<=60 chars, concise)",
  "buttons": [{"type":"QUICK_REPLY","text":"Check Lowest Fare"},{"type":"URL","text":"View Deal","url":"https://flyongo.com"}],
  "sample_values": {"body": ["Rahul", "Delhi to Dubai"], "header": []},
  "notes": ["Short prediction or improvement explanation"]
}`

  const style = input.style ?? 'normal'
  const optimizeFor = input.optimizeFor ?? 'click_rate'
  const styleInstruction: Record<TemplateAiStyle, string> = {
    normal: 'Crisp, trustworthy Indian business tone.',
    poetic: 'Rhythmic, evocative, lyrical storytelling with warm travel imagery.',
    exciting: 'High-energy, urgent, festive Indian launch tone (without spammy all-caps).',
    funny: 'Clever, lighthearted wit tailored to Indian travellers while staying Meta policy compliant.',
  }
  const optimizeInstruction =
    optimizeFor === 'reply_rate'
      ? 'Maximize REPLY RATE: end with an easy conversational question and include QUICK_REPLY buttons.'
      : 'Maximize CLICK RATE: build strong value curiosity and include a compelling URL call-to-action button.'

  const userPrompt =
    input.mode === 'design'
      ? `Design a high-converting Meta v27.0 compliant WhatsApp template for an Indian travel & tourism CRM (FLYONGO).
Category preference: ${input.category || 'Marketing'}. Language code: ${input.language || 'en'}.
Message Style (${style.toUpperCase()}): ${styleInstruction[style]}
Optimization Goal: ${optimizeInstruction}
Goal: ${input.prompt || 'Flight deal / tour offer with INR pricing and strong call to action'}.${searchContextBlock}`
      : `Improve and score this WhatsApp template for Meta Graph API v27.0 approval, zero 131026 frequency-cap friction in India, and high response.
Optimization Goal: ${optimizeInstruction}
Goal: ${input.prompt || 'Maximize approval and customer response in India'}.
Current draft: ${JSON.stringify(baseTemplate)}.${searchContextBlock}`

  const aiOut = await runPromptWithAccountAi(db, accountId, systemPrompt, userPrompt)
  if (!aiOut) {
    return {
      audit: localAudit,
      ai_powered: false,
      ai_notes: [
        'Configure any AI provider in AI Agents -> Setup (or Connectors Hub LLM) for generative AI rewrites; deterministic Meta v26 policy & score audit ran locally.',
      ],
      search_insights: searchInsights,
      search_provider: searchProvider,
    }
  }

  const parsed = extractJsonObject(aiOut.text)
  if (!parsed || typeof parsed.body_text !== 'string') {
    return {
      audit: localAudit,
      ai_powered: true,
      ai_provider: aiOut.provider,
      ai_notes: [aiOut.text.slice(0, 300)],
      search_insights: searchInsights,
      search_provider: searchProvider,
    }
  }

  const rawBody = String(parsed.body_text).trim()
  const vars = extractTemplateVariables(rawBody)
  const rawSamples = (parsed.sample_values as { body?: string[]; header?: string[] } | undefined) ?? {}
  const sampleBody = Array.isArray(rawSamples.body)
    ? rawSamples.body.map(String).slice(0, vars.length)
    : []
  while (sampleBody.length < vars.length) {
    sampleBody.push(`Example${sampleBody.length + 1}`)
  }

  const rawHeaderType = String(parsed.header_type ?? 'none').toLowerCase()
  const headerType: MessageTemplate['header_type'] =
    rawHeaderType === 'text' ? 'text' : undefined
  const headerContent = headerType === 'text' ? String(parsed.header_content ?? '').slice(0, 60) : undefined
  const headerVars = headerContent ? extractTemplateVariables(headerContent) : []
  const sampleHeader =
    headerVars.length > 0
      ? (Array.isArray(rawSamples.header) && rawSamples.header.length >= headerVars.length
          ? rawSamples.header.map(String).slice(0, headerVars.length)
          : headerVars.map((_, i) => `Header${i + 1}`))
      : undefined

  const proposalButtons: TemplateButton[] = Array.isArray(parsed.buttons)
    ? (parsed.buttons as Array<Record<string, unknown>>)
        .slice(0, 3)
        .map((b): TemplateButton | null => {
          const bt = String(b.type ?? '').toUpperCase()
          const text = String(b.text ?? '').trim().slice(0, 25)
          if (!text) return null
          if (bt === 'QUICK_REPLY') return { type: 'QUICK_REPLY', text }
          if (bt === 'URL' && b.url) return { type: 'URL', text, url: String(b.url) }
          if (bt === 'PHONE_NUMBER' && b.phone_number) {
            return { type: 'PHONE_NUMBER', text, phone_number: String(b.phone_number) }
          }
          if (bt === 'COPY_CODE' && b.example) {
            return { type: 'COPY_CODE', text, example: String(b.example) }
          }
          return null
        })
        .filter((x): x is TemplateButton => x !== null)
    : []

  const catRaw = String(parsed.category ?? baseTemplate.category)
  const proposalCat: MessageTemplate['category'] =
    catRaw === 'Utility' || catRaw === 'Authentication' ? catRaw : 'Marketing'

  const proposal: TemplateDraftProposal = {
    name: sanitizeTemplateName(String(parsed.name ?? baseTemplate.name ?? 'flyongo_template')),
    category: proposalCat,
    language: String(parsed.language ?? baseTemplate.language ?? 'en'),
    header_type: headerType,
    header_content: headerContent,
    body_text: rawBody,
    footer_text: typeof parsed.footer_text === 'string' ? parsed.footer_text.slice(0, 60) : undefined,
    buttons: proposalButtons,
    sample_values: {
      body: sampleBody,
      ...(sampleHeader ? { header: sampleHeader } : {}),
    },
  }

  const proposalAudit = auditTemplateDesign(proposal)
  const notes = Array.isArray(parsed.notes)
    ? parsed.notes.map(String).slice(0, 5)
    : []

  return {
    audit: input.mode === 'design' ? proposalAudit : localAudit,
    proposal,
    ai_notes: notes,
    ai_powered: true,
    ai_provider: aiOut.provider,
    search_insights: searchInsights,
    search_provider: searchProvider,
  }
}
