import { NextResponse } from 'next/server'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import {
  assertLocalWriteAllowedResponse,
  assertModuleEnabledResponse,
} from '@/lib/travel-catalogs/feature-flags'

const PRIVATE_IP_OR_LOCAL_HOST =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[::1\]|::1$|fc00:|fd00:|fe80:)/i

export function isPrivateOrReservedIp(ip: string): boolean {
  return PRIVATE_IP_OR_LOCAL_HOST.test(ip.trim())
}

export async function validateFeedSourceUrlWithDns(
  rawUrl: string,
  lookupFn: (hostname: string) => Promise<{ address: string }> = (h) => lookup(h),
): Promise<{ valid: boolean; reason?: string; resolvedIp?: string }> {
  const baseCheck = validateFeedSourceUrl(rawUrl)
  if (!baseCheck.valid) return baseCheck
  try {
    const parsed = new URL(rawUrl)
    if (isIP(parsed.hostname)) {
      if (isPrivateOrReservedIp(parsed.hostname)) {
        return { valid: false, reason: 'Resolved IP is private or reserved (SSRF protection).' }
      }
      return { valid: true, resolvedIp: parsed.hostname }
    }
    const { address } = await lookupFn(parsed.hostname)
    if (isPrivateOrReservedIp(address)) {
      return {
        valid: false,
        reason: `DNS resolved to private/reserved IP ${address} (DNS rebinding protection).`,
      }
    }
    return { valid: true, resolvedIp: address }
  } catch {
    return { valid: false, reason: 'DNS resolution failed for feed URL.' }
  }
}

export function validateFeedSourceUrl(rawUrl: string): { valid: boolean; reason?: string } {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'Only HTTPS feed URLs are permitted.' }
    }
    if (PRIVATE_IP_OR_LOCAL_HOST.test(parsed.hostname)) {
      return { valid: false, reason: 'Private, loopback, or link-local hosts are blocked (SSRF protection).' }
    }
    return { valid: true }
  } catch {
    return { valid: false, reason: 'Invalid URL format.' }
  }
}

export function validateFeedContentSafety(content: string, format: 'csv' | 'xml'): {
  valid: boolean
  reason?: string
} {
  if (format === 'xml') {
    if (/<!DOCTYPE|<!ENTITY/i.test(content)) {
      return { valid: false, reason: 'XML DOCTYPE/ENTITY declarations are blocked (XXE protection).' }
    }
  }
  if (content.length > 5_000_000) {
    return { valid: false, reason: 'Feed payload exceeds 5 MB safety limit.' }
  }
  return { valid: true }
}

export async function POST(request: Request) {
  try {
    const disabledRes = assertModuleEnabledResponse()
    if (disabledRes) return disabledRes

    const { supabase, accountId, userId, role } = await requireRole('admin')
    const writeBlocked = assertLocalWriteAllowedResponse({ role })
    if (writeBlocked) return writeBlocked

    const body = (await request.json().catch(() => null)) as {
      catalog_ref?: string
      name?: string
      format?: 'csv' | 'xml'
      source_url?: string
      schedule_cron?: string
      quarantine_on_error?: boolean
    } | null

    if (!body?.catalog_ref || !body?.name || !body?.format) {
      return NextResponse.json(
        { error: 'catalog_ref, name, and format are required.' },
        { status: 400 },
      )
    }

    if (body.source_url) {
      const urlCheck = validateFeedSourceUrl(body.source_url)
      if (!urlCheck.valid) {
        return NextResponse.json({ error: urlCheck.reason }, { status: 400 })
      }
    }

    const { data: feed, error } = await supabase
      .from('meta_travel_feeds')
      .insert({
        account_id: accountId,
        catalog_ref: body.catalog_ref,
        name: body.name.trim(),
        format: body.format,
        source_url: body.source_url || null,
        schedule_cron: body.schedule_cron || '0 */6 * * *',
        status: 'active',
        quarantine_on_error: body.quarantine_on_error ?? true,
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    await supabase.from('meta_travel_audit_logs').insert({
      account_id: accountId,
      catalog_ref: body.catalog_ref,
      actor_user_id: userId,
      action: 'feed_created',
      details: { feed_id: feed.id, format: body.format, name: body.name },
    })

    return NextResponse.json({ feed })
  } catch (err) {
    return toErrorResponse(err)
  }
}
