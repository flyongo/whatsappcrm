import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as { conversation_id?: string } | null
    const convId = body?.conversation_id?.trim()
    if (!convId) return NextResponse.json({ error: 'conversation_id required' }, { status: 400 })

    const { data: msgs } = await supabase
      .from('messages')
      .select('sender_type, content_text, created_at')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: false })
      .limit(20)

    const transcript = [...(msgs ?? [])]
      .reverse()
      .map((m) => `${m.sender_type === 'customer' ? 'Customer' : 'Agent'}: ${m.content_text || '[Media]'}`)
      .join('\n')

    if (!transcript) {
      return NextResponse.json({ error: 'No messages to summarize' }, { status: 400 })
    }

    let summary = ''
    let sentiment: 'positive' | 'neutral' | 'negative' | 'urgent' = 'neutral'

    const aiCfg = await loadInternalAiConfig(supabase, accountId)
    if (aiCfg?.apiKey) {
      try {
        const res = await generateReply({
          config: aiCfg,
          systemPrompt:
            'Summarize this WhatsApp customer conversation in 2 crisp bullet sentences and classify sentiment strictly as one of: positive, neutral, negative, urgent. Respond ONLY as JSON: {"summary":"...","sentiment":"neutral"}.',
          messages: [{ role: 'user', content: transcript }],
        })
        const cleaned = (res.text || '').replace(/```json|```/g, '').trim()
        const parsed = JSON.parse(cleaned) as { summary?: string; sentiment?: string }
        if (parsed.summary) summary = parsed.summary.trim()
        if (
          parsed.sentiment === 'positive' ||
          parsed.sentiment === 'negative' ||
          parsed.sentiment === 'urgent'
        ) {
          sentiment = parsed.sentiment
        }
      } catch {
        // graceful fallback
      }
    }

    if (!summary) {
      const lastCustomer = [...(msgs ?? [])].find((m) => m.sender_type === 'customer')?.content_text || ''
      const lower = transcript.toLowerCase()
      sentiment =
        /urgent|asap|refund|angry|worst|complaint/.test(lower)
          ? 'urgent'
          : /thank|great|love|confirm|awesome|book/.test(lower)
            ? 'positive'
            : 'neutral'
      summary = `Recent customer inquiry (${msgs?.length ?? 0} messages): "${lastCustomer.slice(0, 140)}".`
    }

    await supabase
      .from('conversations')
      .update({ ai_summary: summary, ai_sentiment: sentiment })
      .eq('id', convId)
      .eq('account_id', accountId)

    return NextResponse.json({ ai_summary: summary, ai_sentiment: sentiment })
  } catch (err) {
    return toErrorResponse(err)
  }
}
