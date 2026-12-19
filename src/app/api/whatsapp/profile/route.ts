import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { decrypt } from '@/lib/whatsapp/encryption'
import {
  getWhatsAppBusinessProfile,
  updateWhatsAppBusinessProfile,
} from '@/lib/whatsapp/meta-api'

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data: cfg } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return NextResponse.json({ configured: false, profile: null })
    }

    const profile = await getWhatsAppBusinessProfile({
      phoneNumberId: cfg.phone_number_id,
      accessToken: decrypt(cfg.access_token),
    }).catch(() => ({} as Record<string, unknown>))

    const pictureUrl =
      typeof (profile as { profile_picture_url?: unknown }).profile_picture_url === 'string'
        ? (profile as { profile_picture_url: string }).profile_picture_url
        : null

    if (pictureUrl) {
      const { data: acc } = await supabase
        .from('accounts')
        .select('logo_url')
        .eq('id', accountId)
        .maybeSingle()

      if (acc && acc.logo_url !== pictureUrl) {
        await supabase
          .from('accounts')
          .update({ logo_url: pictureUrl })
          .eq('id', accountId)
      }
    }

    return NextResponse.json({ configured: true, profile })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })

    const { data: cfg } = await supabase
      .from('whatsapp_config')
      .select('phone_number_id, access_token')
      .eq('account_id', accountId)
      .maybeSingle()

    if (!cfg?.phone_number_id || !cfg?.access_token) {
      return NextResponse.json({ error: 'WhatsApp API not configured' }, { status: 400 })
    }

    try {
      await updateWhatsAppBusinessProfile({
        phoneNumberId: cfg.phone_number_id,
        accessToken: decrypt(cfg.access_token),
        profile: {
          about: typeof body.about === 'string' ? body.about.slice(0, 139) : undefined,
          address: typeof body.address === 'string' ? body.address.slice(0, 256) : undefined,
          description: typeof body.description === 'string' ? body.description.slice(0, 512) : undefined,
          email: typeof body.email === 'string' ? body.email.slice(0, 128) : undefined,
          vertical: typeof body.vertical === 'string' ? body.vertical : undefined,
          websites: Array.isArray(body.websites)
            ? body.websites.map((w) => String(w).trim()).filter(Boolean).slice(0, 2)
            : undefined,
        },
      })
    } catch (metaErr) {
      return NextResponse.json(
        { error: metaErr instanceof Error ? metaErr.message : 'Meta rejected profile update' },
        { status: 400 },
      )
    }

    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
