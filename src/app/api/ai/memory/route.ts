import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  clearSemanticMemory,
  getSemanticMemoryStats,
} from '@/lib/ai/semantic-memory'

/**
 * GET /api/ai/memory — Workspace Semantic Q&A Memory stats & top cached questions.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const stats = await getSemanticMemoryStats(supabase, accountId)
    return NextResponse.json(stats)
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * DELETE /api/ai/memory — Clear cached Q&A memory (admin+).
 */
export async function DELETE() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    await clearSemanticMemory(supabase, accountId)
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
