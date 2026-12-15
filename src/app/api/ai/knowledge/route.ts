import { NextResponse } from 'next/server'
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadEmbeddingsKey } from '@/lib/ai/config'
import { ingestDocument, type IngestResult } from '@/lib/ai/knowledge'
import { distillDocumentIntoMemory } from '@/lib/ai/self-learning'
import { QA_MEMORY_DOC_TITLE } from '@/lib/ai/semantic-memory'
import { AiError } from '@/lib/ai/types'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * GET /api/ai/knowledge
 *
 * List the account's knowledge-base documents (any member).
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    let { data, error } = await supabase
      .from('ai_knowledge_documents')
      .select('id, title, updated_at, attachment_url, attachment_filename, attachment_mime')
      .eq('account_id', accountId)
      .neq('title', QA_MEMORY_DOC_TITLE)
      .order('updated_at', { ascending: false })
    if (error?.code === '42703') {
      const fb = await supabase
        .from('ai_knowledge_documents')
        .select('id, title, updated_at')
        .eq('account_id', accountId)
        .neq('title', QA_MEMORY_DOC_TITLE)
        .order('updated_at', { ascending: false })
      data = fb.data as typeof data
      error = fb.error
    }
    if (error) {
      console.error('[ai/knowledge GET] error:', error)
      return NextResponse.json(
        { error: t('ai.knowledge.loadKbFailed') },
        { status: 500 },
      )
    }
    return NextResponse.json({ documents: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * POST /api/ai/knowledge  (admin+)
 *
 * Create a document, then chunk + (optionally) embed it. If indexing
 * fails the document is still saved so the admin can retry via reindex.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-kb:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    const title = typeof body?.title === 'string' ? body.title.trim() : ''
    const content = typeof body?.content === 'string' ? body.content.trim() : ''
    const attachmentUrl =
      typeof body?.attachment_url === 'string' && body.attachment_url.trim().startsWith('https://')
        ? body.attachment_url.trim()
        : null
    const attachmentFilename =
      typeof body?.attachment_filename === 'string' && body.attachment_filename.trim()
        ? body.attachment_filename.trim().slice(0, 200)
        : null
    const attachmentMime =
      typeof body?.attachment_mime === 'string' && body.attachment_mime.trim()
        ? body.attachment_mime.trim().slice(0, 120)
        : null
    if (!title || !content) {
      return NextResponse.json(
        { error: t('ai.knowledge.titleContentRequired') },
        { status: 400 },
      )
    }

    const { data: doc, error } = await supabase
      .from('ai_knowledge_documents')
      .insert({
        account_id: accountId,
        created_by: userId,
        title,
        content,
        ...(attachmentUrl
          ? {
              attachment_url: attachmentUrl,
              attachment_filename: attachmentFilename,
              attachment_mime: attachmentMime,
            }
          : {}),
      })
      .select('id')
      .single()
    if (error || !doc) {
      console.error('[ai/knowledge POST] insert error:', error)
      return NextResponse.json(
        { error: t('ai.knowledge.saveDocFailed') },
        { status: 500 },
      )
    }

    const { key: embeddingsApiKey, corrupt } = await loadEmbeddingsKey(
      supabase,
      accountId,
    )
    let ingest: IngestResult
    try {
      ingest = await ingestDocument(
        supabase,
        accountId,
        { embeddingsApiKey },
        doc.id,
        content,
      )
    } catch (err) {
      const message = err instanceof AiError ? err.message : t('ai.knowledge.indexingFailed')
      console.error('[ai/knowledge POST] ingest error:', err)
      return NextResponse.json(
        {
          success: true,
          id: doc.id,
          warning: t('ai.knowledge.savedNotIndexed', { message }),
        },
        { status: 200 },
      )
    }
    if (ingest.keywordOnly) {
      const message =
        ingest.embedError instanceof AiError
          ? ingest.embedError.message
          : t('ai.knowledge.indexingFailed')
      console.error('[ai/knowledge POST] embedding error:', ingest.embedError)
      return NextResponse.json({
        success: true,
        id: doc.id,
        keyword_only: true,
        warning: t('ai.knowledge.savedIndexFailed', { message }),
      })
    }

    const distilledFaqs = await distillDocumentIntoMemory(
      supabase,
      accountId,
      title,
      content,
    ).catch(() => 0)

    if (corrupt) {
      return NextResponse.json({
        success: true,
        id: doc.id,
        distilledFaqs,
        warning: t('ai.knowledge.savedKeywordOnly'),
      })
    }
    return NextResponse.json({ success: true, id: doc.id, distilledFaqs })
  } catch (err) {
    return toErrorResponse(err)
  }
}
