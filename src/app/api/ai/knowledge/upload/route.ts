import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { extractTextFromUploadedFile } from '@/lib/ai/pdf-extract'

const MAX_KB_FILE_BYTES = 15 * 1024 * 1024 // 15 MB
const ALLOWED_EXT_RE = /\.(pdf|txt|md|csv|json)$/i
const KB_STORAGE_BUCKET = 'flow-media'

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-kb-upload:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const formData = await request.formData().catch(() => null)
    const file = formData?.get('file')
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: 'File is required' }, { status: 400 })
    }
    if (file.size === 0 || file.size > MAX_KB_FILE_BYTES) {
      return NextResponse.json(
        { error: 'File must be between 1 byte and 15 MB' },
        { status: 400 },
      )
    }
    if (!ALLOWED_EXT_RE.test(file.name)) {
      return NextResponse.json(
        { error: 'Supported formats: PDF, TXT, MD, CSV, JSON' },
        { status: 400 },
      )
    }

    const arrayBuf = await file.arrayBuffer()
    const buffer = Buffer.from(arrayBuf)
    const extractedText = extractTextFromUploadedFile(
      buffer,
      file.type || 'application/octet-stream',
      file.name,
    )

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const storagePath = `kb/${accountId}/${Date.now()}-${safeName}`
    const admin = supabaseAdmin()
    const { error: uploadErr } = await admin.storage
      .from(KB_STORAGE_BUCKET)
      .upload(storagePath, buffer, {
        contentType: file.type || 'application/pdf',
        upsert: false,
      })

    if (uploadErr) {
      console.error('[ai/knowledge/upload] storage upload error:', uploadErr)
      return NextResponse.json(
        { error: `Failed to store attachment: ${uploadErr.message}` },
        { status: 500 },
      )
    }

    const { data: pub } = admin.storage
      .from(KB_STORAGE_BUCKET)
      .getPublicUrl(storagePath)

    return NextResponse.json({
      url: pub.publicUrl,
      filename: file.name,
      mime: file.type || 'application/pdf',
      extractedText: extractedText.slice(0, 60_000),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
