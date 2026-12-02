import type { SupabaseClient } from '@supabase/supabase-js'
import { sendMessageToConversation } from '@/lib/whatsapp/send-message'
import type { TravelBooking } from './types'

export interface TravelSchedulerSettings {
  id?: string
  account_id: string
  quote_followup_enabled: boolean
  quote_followup_hours: number
  pre_departure_enabled: boolean
  pre_departure_hours: number
  post_trip_csat_enabled: boolean
  post_trip_csat_hours: number
  include_negotiation_nudge: boolean
  google_review_url: string | null
}

export const DEFAULT_TRAVEL_SCHEDULER_SETTINGS: Omit<
  TravelSchedulerSettings,
  'account_id'
> = {
  quote_followup_enabled: false,
  quote_followup_hours: 6,
  pre_departure_enabled: false,
  pre_departure_hours: 24,
  post_trip_csat_enabled: false,
  post_trip_csat_hours: 24,
  include_negotiation_nudge: true,
  google_review_url: null,
}

export function buildQuoteFollowupMessage(
  booking: TravelBooking,
  includeNegotiationNudge: boolean,
): string {
  const route =
    booking.booking_type === 'flight'
      ? `${booking.origin || 'DEL'} → ${booking.destination || ''}`
      : booking.destination || 'your tour package'
  const lines = [
    `Hi ${booking.customer_name || 'Traveler'}, friendly reminder on your booking *${booking.booking_ref}* (${route}) for *${booking.currency} ${Number(booking.total_amount).toLocaleString()}*.`,
  ]
  if (booking.payment_link_url) {
    lines.push(`Complete payment here: ${booking.payment_link_url}`)
  }
  if (includeNegotiationNudge && booking.booking_type === 'flight' && !booking.negotiated_price) {
    lines.push(
      'Reply *NEGOTIATE* if you would like our Delhi travel desk to check our lowest net consolidator fare before prices change.',
    )
  }
  lines.push('Reply here anytime if you need help or have shared a UPI screenshot.')
  return lines.join('\n\n')
}

export function buildPreDepartureMessage(booking: TravelBooking): string {
  const route =
    booking.booking_type === 'flight'
      ? `${booking.origin || ''} → ${booking.destination || ''}`
      : booking.destination || 'your trip'
  const dateStr = booking.departure_date || booking.travel_start_date || ''
  return [
    `✈️ *Upcoming Trip Reminder — ${booking.booking_ref}*`,
    `Hi ${booking.customer_name || 'Traveler'}, wishing you a smooth journey for *${route}*${dateStr ? ` on *${dateStr}*` : ''}!`,
    booking.pnr ? `• PNR: *${booking.pnr}*` : null,
    booking.ticket_number ? `• Ticket No: *${booking.ticket_number}*` : null,
    booking.booking_type === 'flight'
      ? '• Tip: Complete web check-in 24h–48h before departure and carry valid government ID / passport.'
      : '• Tip: Keep your hotel/tour vouchers handy and reach out here 24x7 if you need on-trip assistance.',
  ]
    .filter(Boolean)
    .join('\n')
}

export function buildPostTripCsatMessage(
  booking: TravelBooking,
  googleReviewUrl?: string | null,
): string {
  const lines = [
    `🙏 Thank you for travelling with us on booking *${booking.booking_ref}*!`,
    `How was your experience with our travel desk? Reply with a rating from *1 to 5* or share any feedback right here.`,
  ]
  if (googleReviewUrl?.trim()) {
    lines.push(`If you loved our service, a quick review helps us grow: ${googleReviewUrl.trim()}`)
  }
  return lines.join('\n\n')
}

export async function runTravelSchedulerSweep(
  db: SupabaseClient,
  args: { accountId?: string; now?: Date } = {},
): Promise<{
  quoteFollowupsSent: number
  preDepartureSent: number
  postTripSent: number
}> {
  const now = args.now ?? new Date()
  let settingsQuery = db.from('travel_scheduler_settings').select('*')
  if (args.accountId) {
    settingsQuery = settingsQuery.eq('account_id', args.accountId)
  }

  const { data: settingsRows } = await settingsQuery
  const allSettings = (settingsRows ?? []) as TravelSchedulerSettings[]

  let quoteFollowupsSent = 0
  let preDepartureSent = 0
  let postTripSent = 0

  for (const cfg of allSettings) {
    if (
      !cfg.quote_followup_enabled &&
      !cfg.pre_departure_enabled &&
      !cfg.post_trip_csat_enabled
    ) {
      continue
    }

    // 1. Abandoned Quote / Payment Follow-up
    if (cfg.quote_followup_enabled) {
      const cutoffIso = new Date(
        now.getTime() - Math.max(1, cfg.quote_followup_hours) * 60 * 60 * 1000,
      ).toISOString()
      const { data: dueQuotes } = await db
        .from('travel_bookings')
        .select('*')
        .eq('account_id', cfg.account_id)
        .in('status', ['quoted', 'awaiting_payment'])
        .in('payment_status', ['unpaid', 'link_sent'])
        .is('quote_followup_sent_at', null)
        .not('conversation_id', 'is', null)
        .lte('created_at', cutoffIso)
        .limit(25)

      for (const b of (dueQuotes ?? []) as TravelBooking[]) {
        if (!b.conversation_id) continue
        try {
          await sendMessageToConversation(db, cfg.account_id, {
            conversationId: b.conversation_id,
            messageType: 'text',
            contentText: buildQuoteFollowupMessage(b, cfg.include_negotiation_nudge),
          })
          await db
            .from('travel_bookings')
            .update({ quote_followup_sent_at: now.toISOString() })
            .eq('id', b.id)
          quoteFollowupsSent++
        } catch (err) {
          console.warn('[travel-scheduler] quote follow-up skipped:', b.id, err)
        }
      }
    }

    // 2. Pre-Departure / Web Check-in Reminder
    if (cfg.pre_departure_enabled) {
      const windowEnd = new Date(
        now.getTime() + Math.max(1, cfg.pre_departure_hours) * 60 * 60 * 1000,
      )
      const todayDate = now.toISOString().slice(0, 10)
      const endDate = windowEnd.toISOString().slice(0, 10)

      const { data: upcoming } = await db
        .from('travel_bookings')
        .select('*')
        .eq('account_id', cfg.account_id)
        .eq('status', 'ticketed')
        .is('pre_departure_reminder_sent_at', null)
        .not('conversation_id', 'is', null)
        .limit(40)

      for (const b of (upcoming ?? []) as TravelBooking[]) {
        const travelDate = b.departure_date || b.travel_start_date
        if (!travelDate || !b.conversation_id) continue
        if (travelDate < todayDate || travelDate > endDate) continue
        try {
          await sendMessageToConversation(db, cfg.account_id, {
            conversationId: b.conversation_id,
            messageType: 'text',
            contentText: buildPreDepartureMessage(b),
          })
          await db
            .from('travel_bookings')
            .update({ pre_departure_reminder_sent_at: now.toISOString() })
            .eq('id', b.id)
          preDepartureSent++
        } catch (err) {
          console.warn('[travel-scheduler] pre-departure skipped:', b.id, err)
        }
      }
    }

    // 3. Post-Trip CSAT & Review Nudge
    if (cfg.post_trip_csat_enabled) {
      const cutoffDate = new Date(
        now.getTime() - Math.max(1, cfg.post_trip_csat_hours) * 60 * 60 * 1000,
      )
        .toISOString()
        .slice(0, 10)

      const { data: completed } = await db
        .from('travel_bookings')
        .select('*')
        .eq('account_id', cfg.account_id)
        .eq('status', 'ticketed')
        .is('post_trip_csat_sent_at', null)
        .not('conversation_id', 'is', null)
        .limit(40)

      for (const b of (completed ?? []) as TravelBooking[]) {
        const refDate = b.return_date || b.departure_date || b.travel_start_date
        if (!refDate || !b.conversation_id) continue
        if (refDate > cutoffDate) continue
        try {
          await sendMessageToConversation(db, cfg.account_id, {
            conversationId: b.conversation_id,
            messageType: 'text',
            contentText: buildPostTripCsatMessage(b, cfg.google_review_url),
          })
          await db
            .from('travel_bookings')
            .update({ post_trip_csat_sent_at: now.toISOString() })
            .eq('id', b.id)
          postTripSent++
        } catch (err) {
          console.warn('[travel-scheduler] post-trip CSAT skipped:', b.id, err)
        }
      }
    }
  }

  return { quoteFollowupsSent, preDepartureSent, postTripSent }
}
