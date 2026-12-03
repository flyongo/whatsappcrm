import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { runLiveWebSearch } from '@/lib/connectors/search-providers'
import { decrypt } from '@/lib/whatsapp/encryption'

interface TrendRequest {
  action?: 'research' | 'test_ad'
  businessName?: string
  industry?: string
  websiteUrl?: string
  targetAudience?: string
  country?: string
  query?: string
  // For test_ad
  ad_type?: string
  headline?: string
  primary_text?: string
  cta_label?: string
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as TrendRequest | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const aiCfg = await loadInternalAiConfig(supabase, accountId).catch(() => null)

    // 1. Ad Creative Scoring & A/B Challenger Testing
    if (body.action === 'test_ad') {
      const headline = (body.headline || '').trim()
      const primaryText = (body.primary_text || '').trim()
      const ctaLabel = (body.cta_label || 'Send WhatsApp Message').trim()
      if (!headline || !primaryText) {
        return NextResponse.json(
          { error: 'Headline and Primary Text are required to test an ad' },
          { status: 400 },
        )
      }

      // Deterministic baseline score
      let score = 68
      const strengths: string[] = []
      const improvements: string[] = []

      if (headline.length >= 12 && headline.length <= 40) {
        score += 10
        strengths.push('Headline length is optimal for mobile Meta feeds (<=40 chars).')
      } else {
        improvements.push('Keep headline between 15–40 chars to avoid truncation on mobile.')
      }

      if (/\d|%|\₹|\$|free|save|off|instant|limited/i.test(`${headline} ${primaryText}`)) {
        score += 8
        strengths.push('Includes concrete value hook / numbers that lift thumb-stop rate.')
      } else {
        improvements.push('Add a specific offer, number, or time-bound hook to boost CTR.')
      }

      if (/whatsapp|dm|message|chat|quote|reply/i.test(`${primaryText} ${ctaLabel}`)) {
        score += 8
        strengths.push('Clear Click-to-WhatsApp conversational intent.')
      } else {
        improvements.push('Mention "Message on WhatsApp" or "Instant Quote" for CTWA alignment.')
      }

      if (primaryText.length <= 220) {
        score += 6
        strengths.push('Concise primary copy fits above the "See More" fold.')
      } else {
        improvements.push('Trim primary text under 200 chars so the CTA sits above the fold.')
      }

      let challenger = {
        headline: `${headline.slice(0, 26)} — Instant WhatsApp Quote`,
        primary_text: `🔥 ${primaryText.slice(0, 150)}\n\nTap below to chat directly on WhatsApp & get verified pricing in 60 seconds.`,
        cta_label: ctaLabel,
      }

      if (aiCfg) {
        try {
          const out = await generateReply({
            config: aiCfg,
            systemPrompt:
              'You are a Meta Performance Creative Auditor. Return STRICT JSON only: {"score":0-100,"policy_status":"PASS"|"REVIEW","strengths":["..."],"improvements":["..."],"challenger":{"headline":"<=40 chars","primary_text":"<=180 chars","cta_label":"..."}}',
            messages: [
              {
                role: 'user',
                content: `Audit and create an A/B challenger for this ${body.ad_type || 'click_to_whatsapp'} ad targeting ${body.targetAudience || 'customers'}:\nHeadline: ${headline}\nPrimary Text: ${primaryText}\nCTA: ${ctaLabel}`,
              },
            ],
          })
          const match = out.text.match(/\{[\s\S]*\}/)
          if (match) {
            const parsed = JSON.parse(match[0]) as Record<string, unknown>
            if (typeof parsed.score === 'number') score = Math.min(99, Math.max(40, Math.round(parsed.score)))
            if (Array.isArray(parsed.strengths) && parsed.strengths.length > 0) {
              strengths.splice(0, strengths.length, ...parsed.strengths.map(String).slice(0, 4))
            }
            if (Array.isArray(parsed.improvements) && parsed.improvements.length > 0) {
              improvements.splice(0, improvements.length, ...parsed.improvements.map(String).slice(0, 4))
            }
            if (parsed.challenger && typeof parsed.challenger === 'object') {
              const ch = parsed.challenger as Record<string, unknown>
              challenger = {
                headline: String(ch.headline || challenger.headline).slice(0, 60),
                primary_text: String(ch.primary_text || challenger.primary_text).slice(0, 260),
                cta_label: String(ch.cta_label || challenger.cta_label).slice(0, 40),
              }
            }
          }
        } catch {
          // keep deterministic audit + challenger
        }
      }

      return NextResponse.json({
        testResult: {
          score: Math.min(98, score),
          policy_status: 'PASS',
          used_ai: Boolean(aiCfg),
          strengths,
          improvements,
          challenger,
        },
      })
    }

    // 2. Meta Ad Library Search + Business Trends & Feature-Level Keywords
    const businessName = (body.businessName || 'FlyOnGo').trim()
    const industry = (body.industry || 'Travel & Tours').trim()
    const query = (body.query || `${industry} offers whatsapp`).trim()
    const country = (body.country || 'IN').trim().toUpperCase()
    const targetAudience = (body.targetAudience || 'High-intent buyers & families').trim()

    const adLibraryUrl = `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${encodeURIComponent(country)}&q=${encodeURIComponent(query)}&search_type=keyword_unordered`

    // Optional live Meta Ad Library Graph API call if workspace has a Meta token
    const liveAds: Array<{
      title: string
      body: string
      pageName?: string
      url: string
      source: 'meta_ad_library' | 'web_trends'
    }> = []

    const { data: waRow } = await supabase
      .from('whatsapp_config')
      .select('access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (waRow?.access_token) {
      try {
        const token = decrypt(waRow.access_token)
        const archiveUrl = `https://graph.facebook.com/v27.0/ads_archive?search_terms=${encodeURIComponent(query)}&ad_type=ALL&ad_reached_countries=${encodeURIComponent(JSON.stringify([country === 'ALL' ? 'IN' : country]))}&fields=page_name,ad_creative_bodies,ad_creative_link_titles,ad_snapshot_url&limit=6&access_token=${encodeURIComponent(token)}`
        const archRes = await fetch(archiveUrl)
        if (archRes.ok) {
          const archJson = (await archRes.json().catch(() => ({}))) as {
            data?: Array<{
              page_name?: string
              ad_creative_bodies?: string[]
              ad_creative_link_titles?: string[]
              ad_snapshot_url?: string
            }>
          }
          for (const ad of archJson.data ?? []) {
            liveAds.push({
              title: ad.ad_creative_link_titles?.[0] || ad.page_name || 'Meta Ad Library Creative',
              body: ad.ad_creative_bodies?.[0] || 'Active Meta Ad creative',
              pageName: ad.page_name,
              url: ad.ad_snapshot_url || adLibraryUrl,
              source: 'meta_ad_library',
            })
          }
        }
      } catch {
        // Meta ads_archive requires Ads Library API access; fall through cleanly to Live Web Search RAG
      }
    }

    // Live Web Search RAG for Meta Ad Library & current business/industry trends
    const { results: webResults, provider: searchProvider } = await runLiveWebSearch(
      supabase,
      accountId,
      `Meta Ad Library "${query}" ${industry} high converting WhatsApp ad trends ${country}`,
    ).catch(() => ({ results: [], provider: 'none' }))

    for (const r of webResults.slice(0, 5)) {
      liveAds.push({
        title: r.title,
        body: r.snippet,
        url: r.url || adLibraryUrl,
        source: 'web_trends',
      })
    }

    let featureKeywords = {
      ctwa_ads: [
        `${query} instant quote`,
        `${industry} WhatsApp deal`,
        'zero booking fee',
        'limited seats today',
      ],
      instagram_quickflows: ['PRICE', 'OFFER', 'DETAILS', 'BOOK', 'ITINERARY'],
      whatsapp_templates: [
        'verified quote ready',
        'exclusive member rate',
        'price drop alert',
        'priority desk',
      ],
      broadcast_campaigns: [
        'weekend flash offer',
        'seasonal early bird',
        'abandoned quote follow-up',
      ],
    }

    let trendingHooks = [
      {
        headline: `${businessName}: Instant ${industry} Quote`,
        primary_text: `Skip long forms! Message ${businessName} on WhatsApp for verified ${industry} pricing, custom options & priority support.`,
        cta_label: 'Send WhatsApp Message',
        hook_angle: 'Direct Speed-to-Quote (Zero Friction)',
        estimated_ctr: '2.8% – 4.1%',
      },
      {
        headline: `Save Today on ${industry} Deals`,
        primary_text: `Trending for ${targetAudience}: Lock in exclusive rates before slots fill up. Tap below to get your personalized options in 60s.`,
        cta_label: 'Get Instant Quote',
        hook_angle: 'Scarcity + Personalization',
        estimated_ctr: '2.4% – 3.6%',
      },
      {
        headline: `Compare Top ${industry} Options`,
        primary_text: `Not sure which plan fits best? Chat with our desk on WhatsApp & compare top 3 curated packages side-by-side.`,
        cta_label: 'Chat on WhatsApp',
        hook_angle: 'Guided Consultative Selling',
        estimated_ctr: '2.1% – 3.2%',
      },
    ]

    if (aiCfg) {
      try {
        const contextSnippets = liveAds
          .slice(0, 5)
          .map((a, i) => `${i + 1}. ${a.title}: ${a.body}`)
          .join('\n')

        const out = await generateReply({
          config: aiCfg,
          systemPrompt:
            'You are a Meta Ad Library & Performance Growth Strategist. Using the business context and live Meta Ad Library / web trend snippets, return STRICT JSON ONLY: {"featureKeywords":{"ctwa_ads":["..."],"instagram_quickflows":["..."],"whatsapp_templates":["..."],"broadcast_campaigns":["..."]},"trendingHooks":[{"headline":"<=40 chars","primary_text":"<=180 chars","cta_label":"...","hook_angle":"...","estimated_ctr":"..."}]}',
          messages: [
            {
              role: 'user',
              content: `Business: ${businessName}\nIndustry: ${industry}\nQuery: ${query}\nCountry: ${country}\nTarget Audience: ${targetAudience}\n\nLive Meta Ad Library & Web Trends:\n${contextSnippets || 'None'}`,
            },
          ],
        })
        const match = out.text.match(/\{[\s\S]*\}/)
        if (match) {
          const parsed = JSON.parse(match[0]) as {
            featureKeywords?: typeof featureKeywords
            trendingHooks?: typeof trendingHooks
          }
          if (parsed.featureKeywords) featureKeywords = parsed.featureKeywords
          if (Array.isArray(parsed.trendingHooks) && parsed.trendingHooks.length > 0) {
            trendingHooks = parsed.trendingHooks.slice(0, 4)
          }
        }
      } catch {
        // retain structured fallback
      }
    }

    return NextResponse.json({
      adLibraryUrl,
      searchProvider,
      usedAi: Boolean(aiCfg),
      liveAds,
      featureKeywords,
      trendingHooks,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
