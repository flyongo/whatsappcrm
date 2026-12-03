import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadInternalAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const body = (await request.json().catch(() => null)) as {
      question?: string
      metrics?: Record<string, unknown>
    } | null
    const question = body?.question?.trim()
    if (!question) return NextResponse.json({ error: 'question required' }, { status: 400 })

    const aiCfg = await loadInternalAiConfig(supabase, accountId)
    if (!aiCfg?.apiKey) {
      return NextResponse.json({
        answer: `Analytics snapshot: ${JSON.stringify(body?.metrics ?? {}).slice(0, 300)}. (Configure an AI key in AI Agents → Setup for deeper natural-language insights.)`,
      })
    }

    const res = await generateReply({
      config: aiCfg,
      systemPrompt:
        'You are the FlyOnGo Meta CRM Analytics AI. Answer the user question concisely using ONLY the provided workspace analytics JSON.',
      messages: [
        {
          role: 'user',
          content: `Question: ${question}\n\nMetrics JSON:\n${JSON.stringify(body?.metrics ?? {})}`,
        },
      ],
    })

    return NextResponse.json({ answer: (res.text || '').trim() })
  } catch (err) {
    return toErrorResponse(err)
  }
}
