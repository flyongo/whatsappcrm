import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { distillWorkspaceHistoryAndDocs } from '@/lib/ai/self-learning'
import { getSemanticMemoryStats } from '@/lib/ai/semantic-memory'

/**
 * POST /api/ai/memory/train — 1-click Self-Learning Distillation across all
 * uploaded Knowledge Base documents and historical WhatsApp chats.
 */
export async function POST() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const result = await distillWorkspaceHistoryAndDocs(supabase, accountId)
    const stats = await getSemanticMemoryStats(supabase, accountId)
    return NextResponse.json({
      ok: true,
      ...result,
      stats,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
