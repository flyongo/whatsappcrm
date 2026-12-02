import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'

function slugifyPackage(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `tour-${Date.now()}`
  )
}

export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('viewer')
    const { data, error } = await supabase
      .from('tour_packages')
      .select('*')
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ packages: data ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const body = (await request.json().catch(() => null)) as {
      title?: string
      slug?: string
      destination?: string
      duration_days?: number
      duration_nights?: number
      price_amount?: number
      currency?: string
      short_description?: string | null
      inclusions?: string | null
      itinerary?: unknown[]
      highlights?: string[]
      is_active?: boolean
    } | null

    if (!body?.title?.trim() || !body?.destination?.trim()) {
      return NextResponse.json(
        { error: 'Title and destination are required' },
        { status: 400 },
      )
    }

    const baseSlug = slugifyPackage(body.slug || body.title)
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 6)}`

    const { data, error } = await supabase
      .from('tour_packages')
      .insert({
        account_id: accountId,
        created_by: userId,
        slug,
        title: body.title.trim(),
        destination: body.destination.trim(),
        duration_days: Math.max(1, Number(body.duration_days ?? 1) || 1),
        duration_nights: Math.max(0, Number(body.duration_nights ?? 0) || 0),
        price_amount: Math.max(0, Number(body.price_amount ?? 0) || 0),
        currency: (body.currency || 'INR').toUpperCase(),
        short_description: body.short_description?.trim() || null,
        inclusions: body.inclusions?.trim() || null,
        itinerary: Array.isArray(body.itinerary) ? body.itinerary : [],
        highlights: Array.isArray(body.highlights) ? body.highlights : [],
        is_active: body.is_active !== false,
      })
      .select('*')
      .single()

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || 'Failed to create tour package' },
        { status: 500 },
      )
    }
    return NextResponse.json({ package: data }, { status: 201 })
  } catch (err) {
    return toErrorResponse(err)
  }
}
