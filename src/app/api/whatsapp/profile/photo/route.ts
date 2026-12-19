import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  getWhatsAppBusinessProfile,
  resolveMetaAppId,
  updateWhatsAppBusinessProfile,
  uploadResumableMedia,
} from '@/lib/whatsapp/meta-api'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/jpg'])
const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024

/**
 * Proxy the live WhatsApp Business Profile picture directly from Meta Cloud API
 * so the browser never hits expired or hotlink-blocked `pps.whatsapp.net` URLs.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data: cfg } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return new NextResponse(null, { status: 404 })
    }

    const profile = await getWhatsAppBusinessProfile({
      phoneNumberId: cfg.phone_number_id,
      accessToken: decrypt(cfg.access_token),
    }).catch(() => null)

    const pictureUrl =
      profile && typeof (profile as { profile_picture_url?: unknown }).profile_picture_url === 'string'
        ? (profile as { profile_picture_url: string }).profile_picture_url
        : null

    if (!pictureUrl) {
      return new NextResponse(null, { status: 404 })
    }

    const imgRes = await fetch(pictureUrl, { signal: AbortSignal.timeout(8_000) }).catch(() => null)
    if (!imgRes || !imgRes.ok) {
      return new NextResponse(null, { status: 404 })
    }

    const contentType = imgRes.headers.get('content-type') || 'image/jpeg'
    const buf = await imgRes.arrayBuffer()
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=1800, stale-while-revalidate=3600',
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { data: cfg } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token, meta_app_id')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return NextResponse.json({ error: 'WhatsApp Cloud API not configured' }, { status: 400 })
    }

    const formData = await request.formData().catch(() => null)
    const file = formData?.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Image file is required' }, { status: 400 })
    }

    const mimeType = file.type || 'image/jpeg'
    if (!ALLOWED_IMAGE_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: 'WhatsApp profile image must be JPEG or PNG' },
        { status: 400 },
      )
    }
    if (file.size === 0 || file.size > MAX_PROFILE_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Profile image must be under 5 MB (recommended 640x640 px)' },
        { status: 400 },
      )
    }

    const accessToken = decrypt(cfg.access_token)
    const appId = await resolveMetaAppId({
      accessToken,
      metaAppId: (cfg as { meta_app_id?: string | null }).meta_app_id,
    })
    if (!appId) {
      return NextResponse.json(
        { error: 'META_APP_ID is required (or use a System User token with app access) to upload profile images.' },
        { status: 400 },
      )
    }

    const bytes = new Uint8Array(await file.arrayBuffer())
    let handle = ''
    try {
      const uploaded = await uploadResumableMedia({
        appId,
        accessToken,
        fileName: file.name || 'whatsapp-profile.jpg',
        mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        bytes,
      })
      handle = uploaded.handle

      await updateWhatsAppBusinessProfile({
        phoneNumberId: cfg.phone_number_id,
        accessToken,
        profile: {
          profile_picture_handle: handle,
        },
      })
    } catch (metaErr) {
      return NextResponse.json(
        { error: metaErr instanceof Error ? metaErr.message : 'Meta rejected the profile image upload' },
        { status: 400 },
      )
    }

    const profile = await getWhatsAppBusinessProfile({
      phoneNumberId: cfg.phone_number_id,
      accessToken,
    }).catch(() => ({} as Record<string, unknown>))

    const pictureUrl =
      typeof (profile as { profile_picture_url?: unknown }).profile_picture_url === 'string'
        ? (profile as { profile_picture_url: string }).profile_picture_url
        : null

    if (pictureUrl) {
      await supabase
        .from('accounts')
        .update({ logo_url: pictureUrl })
        .eq('id', accountId)
    }

    return NextResponse.json({ ok: true, handle, profile })
  } catch (err) {
    return toErrorResponse(err)
  }
}
