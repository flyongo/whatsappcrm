import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const [adsRes, flowsRes, agentsRes, waRes] = await Promise.all([
      supabase
        .from('ads_campaigns')
        .select('*')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('flows')
        .select('id, name, status')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('ai_sales_agents')
        .select('id, name, role_type')
        .eq('account_id', accountId)
        .order('created_at', { ascending: false }),
      supabase
        .from('whatsapp_config')
        .select('phone_number_id')
        .eq('account_id', accountId)
        .maybeSingle(),
    ])

    if (adsRes.error) {
      return NextResponse.json({ error: adsRes.error.message }, { status: 500 })
    }

    return NextResponse.json({
      ads: adsRes.data ?? [],
      flows: flowsRes.data ?? [],
      agents: agentsRes.data ?? [],
      hasWhatsApp: Boolean(waRes.data?.phone_number_id),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      action?: 'generate' | 'create' | 'delete' | 'toggle'
      id?: string
      status?: string
      name?: string
      ad_type?: 'click_to_whatsapp' | 'whatsapp_status' | 'lead_form' | 'website_to_whatsapp'
      business_name?: string
      website_url?: string
      target_audience?: string
      meta_ad_id?: string
      headline?: string
      primary_text?: string
      cta_label?: string
      media_type?: 'image' | 'video'
      aspect_ratio?: string
      image_prompt?: string
      trigger_flow_id?: string | null
      trigger_agent_id?: string | null
      daily_budget_inr?: number
    } | null

    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    if (body.action === 'delete' && body.id) {
      await supabase
        .from('ads_campaigns')
        .delete()
        .eq('id', body.id)
        .eq('account_id', accountId)
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'toggle' && body.id && body.status) {
      const next = body.status === 'active' ? 'paused' : 'active'
      const { data } = await supabase
        .from('ads_campaigns')
        .update({ status: next })
        .eq('id', body.id)
        .eq('account_id', accountId)
        .select()
        .single()
      return NextResponse.json({ ad: data })
    }

    if (body.action === 'generate') {
      const biz = body.business_name?.trim() || 'FLYONGO Travel'
      const site = body.website_url?.trim() || 'https://flyongo.com'
      const audience = body.target_audience?.trim() || 'Indian leisure & corporate flyers'
      const adType = body.ad_type || 'click_to_whatsapp'

      let headline = `${biz} — Save up to 18% on Verified Fares`
      let primaryText = `Planning your next getaway? Message ${biz} directly on WhatsApp for instant net-fare flight quotes, customized holiday packages & ₹0 convenience fee offers (${site}).`
      let ctaLabel = adType === 'lead_form' ? 'Get Instant Quote' : 'Send WhatsApp Message'
      let imagePrompt = `Modern vibrant travel banner (${body.aspect_ratio || '3:4'}) showing happy Indian travellers departing at sunset, clean purple-indigo typography overlay, minimal text`

      const cfg = await loadInternalAiConfig(supabase, accountId).catch(() => null)
      if (cfg) {
        try {
          const out = await generateReply({
            config: cfg,
            systemPrompt:
              'You are a Meta Performance Ads Strategist for India. Return STRICT JSON: {"headline":"<=40 chars","primary_text":"<=180 chars","cta_label":"...","image_prompt":"..."}',
            messages: [
              {
                role: 'user',
                content: `Create a high-converting ${adType} ad for ${biz}. Website: ${site}. Target audience: ${audience}. Aspect ratio: ${body.aspect_ratio || '3:4'}.`,
              },
            ],
          })
          const match = out.text.match(/\{[\s\S]*\}/)
          if (match) {
            const parsed = JSON.parse(match[0]) as Record<string, unknown>
            if (typeof parsed.headline === 'string') headline = parsed.headline.slice(0, 60)
            if (typeof parsed.primary_text === 'string') primaryText = parsed.primary_text.slice(0, 300)
            if (typeof parsed.cta_label === 'string') ctaLabel = parsed.cta_label.slice(0, 40)
            if (typeof parsed.image_prompt === 'string') imagePrompt = parsed.image_prompt.slice(0, 250)
          }
        } catch {
          // fallback copy stays intact
        }
      }

      return NextResponse.json({
        draft: {
          headline,
          primary_text: primaryText,
          cta_label: ctaLabel,
          image_prompt: imagePrompt,
        },
      })
    }

    const name = body.name?.trim() || `${body.ad_type || 'CTWA'} Ad Campaign`
    const { data, error } = await supabase
      .from('ads_campaigns')
      .insert({
        account_id: accountId,
        created_by: userId,
        name,
        ad_type: body.ad_type || 'click_to_whatsapp',
        status: 'active',
        meta_ad_id: body.meta_ad_id?.trim() || null,
        website_url: body.website_url?.trim() || null,
        target_audience: body.target_audience?.trim() || null,
        headline: body.headline?.trim() || null,
        primary_text: body.primary_text?.trim() || null,
        cta_label: body.cta_label?.trim() || 'Send WhatsApp Message',
        media_type: body.media_type === 'video' ? 'video' : 'image',
        aspect_ratio: body.aspect_ratio || '3:4',
        image_prompt: body.image_prompt?.trim() || null,
        trigger_flow_id: body.trigger_flow_id || null,
        trigger_agent_id: body.trigger_agent_id || null,
        daily_budget_inr: Number(body.daily_budget_inr) || 500,
      })
      .select()
      .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ad: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
