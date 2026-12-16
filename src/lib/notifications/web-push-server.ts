import {
  generateVAPIDKeys,
  sendNotification,
  setVapidDetails,
} from 'web-push'
import { supabaseAdmin } from '@/lib/flows/admin-client'

interface VapidConfig {
  publicKey: string
  privateKey: string
  subject: string
}

let cachedVapid: VapidConfig | null = null

export async function getOrCreateVapidKeys(): Promise<VapidConfig> {
  const envPub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim()
  const envPriv = process.env.VAPID_PRIVATE_KEY?.trim()
  const envSub = process.env.VAPID_SUBJECT?.trim() || 'mailto:support@flyongo.travel'

  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv, subject: envSub }
  }

  if (cachedVapid) return cachedVapid

  const admin = supabaseAdmin()
  const { data: existing } = await admin
    .from('web_push_vapid_keys')
    .select('public_key, private_key, subject')
    .eq('id', 'default')
    .maybeSingle()

  if (existing?.public_key && existing?.private_key) {
    cachedVapid = {
      publicKey: existing.public_key,
      privateKey: existing.private_key,
      subject: existing.subject || envSub,
    }
    return cachedVapid
  }

  const generated = generateVAPIDKeys()
  await admin
    .from('web_push_vapid_keys')
    .upsert(
      {
        id: 'default',
        public_key: generated.publicKey,
        private_key: generated.privateKey,
        subject: envSub,
      },
      { onConflict: 'id', ignoreDuplicates: true },
    )

  const { data: finalRow } = await admin
    .from('web_push_vapid_keys')
    .select('public_key, private_key, subject')
    .eq('id', 'default')
    .single()

  cachedVapid = {
    publicKey: finalRow?.public_key || generated.publicKey,
    privateKey: finalRow?.private_key || generated.privateKey,
    subject: finalRow?.subject || envSub,
  }
  return cachedVapid
}

export async function sendWebPushToAccount(params: {
  accountId: string
  title: string
  body: string
  url?: string
  tag?: string
  isCall?: boolean
}): Promise<{ sent: number; removed: number }> {
  const { accountId, title, body, url = '/inbox', tag, isCall = false } = params
  try {
    const admin = supabaseAdmin()
    const [vapid, subsRes] = await Promise.all([
      getOrCreateVapidKeys(),
      admin
        .from('web_push_subscriptions')
        .select('id, endpoint, p256dh, auth, sound_enabled')
        .eq('account_id', accountId),
    ])

    const subs = subsRes.data ?? []
    if (subs.length === 0) return { sent: 0, removed: 0 }

    setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey)

    const staleIds: string[] = []
    let sent = 0

    await Promise.all(
      subs.map(async (sub) => {
        const payload = JSON.stringify({
          title,
          body,
          url,
          tag: tag || (isCall ? 'wacrm-call' : 'wacrm-msg'),
          isCall,
          sound: sub.sound_enabled !== false,
        })
        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
            {
              TTL: isCall ? 60 : 300,
              urgency: 'high',
            },
          )
          sent += 1
        } catch (err) {
          const status = (err as { statusCode?: number })?.statusCode
          if (status === 404 || status === 410) {
            staleIds.push(sub.id)
          } else {
            console.warn('[web-push] delivery error:', status ?? err)
          }
        }
      }),
    )

    if (staleIds.length > 0) {
      await admin.from('web_push_subscriptions').delete().in('id', staleIds)
    }

    return { sent, removed: staleIds.length }
  } catch (err) {
    console.warn('[web-push] sendWebPushToAccount failed:', err)
    return { sent: 0, removed: 0 }
  }
}
