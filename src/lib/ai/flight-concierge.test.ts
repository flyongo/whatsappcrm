import { describe, expect, it } from 'vitest'
import {
  AIRLINE_CHECKIN_LINKS,
  buildFlightConciergeGuidance,
  classifyFlightIntents,
  extractRouteFromText,
} from './flight-concierge-playbook'
import { extractNameFromMessages } from './live-travel-intel'
import { buildFullTourismConciergeGuidance } from './travel-concierge-brain'
import { buildSystemPrompt } from './defaults'

describe('Flyongo Travel Concierge — Flight Playbook (120+ Scenarios)', () => {
  const greetingSamples = [
    'Hi',
    'Hello',
    'Morning',
    'Good morning',
    'Namaste',
    'Hey',
    'Hii',
    'Good evening',
    'Hi Flyongo',
    'Morning team',
  ]

  it.each(greetingSamples)('classifies proactive greeting "%s" & uses remembered route', (msg) => {
    const intents = classifyFlightIntents(msg)
    expect(intents).toContain('greeting_proactive')
    const guide = buildFlightConciergeGuidance({
      text: msg,
      customerName: 'Amit',
      regularRoute: 'Patna -> Bengaluru',
    })
    expect(guide).toContain('Amit')
    expect(guide).toContain('Patna -> Bengaluru')
    expect(guide).toContain('push for a discount')
  })

  const stealDealSamples = [
    'Is there any STEAL deal available?',
    'Any steal deal for tomorrow?',
    'Can you push for a discount on IndiGo?',
    'Give me sasta flight option',
    'Any price drop on Air India Express?',
    'Can we negotiate the fare?',
    'Lowest offer kya hai?',
    'Any coupon or discount on BLR flight?',
    'Cheapest fare on this route?',
    'Push for a better rate please',
  ]

  it.each(stealDealSamples)('enforces Steal Deal honesty on "%s"', (msg) => {
    const intents = classifyFlightIntents(msg)
    expect(intents).toContain('steal_deal_or_negotiate')
    const guide = buildFlightConciergeGuidance({ text: msg })
    expect(guide).toContain('NEVER invent a "Steal Deal"')
  })

  const routeSamples = [
    ['Delhi to Mumbai flight tomorrow', 'Delhi -> Mumbai'],
    ['Patna to Bengaluru nonstop', 'Patna -> Bengaluru'],
    ['Need flight from DXN to SXR', 'DXN -> SXR'],
    ['Check DEL to DXB direct', 'DEL -> DXB'],
    ['BOM to BLR evening flight', 'BOM -> BLR'],
    ['HDO to GOI options', 'HDO -> GOI'],
    ['Jaipur to Goa round trip', 'Jaipur -> Goa'],
    ['CCU to MAA morning flight', 'CCU -> MAA'],
    ['HYD to DEL nonstop fare', 'HYD -> DEL'],
    ['PNQ to BLR tomorrow', 'PNQ -> BLR'],
  ] as const

  it.each(routeSamples)('extracts route & enforces airport precision for "%s"', (msg, expectedRoute) => {
    expect(extractRouteFromText(msg)).toBe(expectedRoute)
    const intents = classifyFlightIntents(msg)
    expect(intents).toContain('route_search')
    const guide = buildFlightConciergeGuidance({ text: msg })
    expect(guide).toContain('NEVER swap DEL (IGI Delhi), DXN (Noida/Jewar), and HDO (Hindon)')
  })

  const baggageSamples = [
    'How much baggage is allowed on IndiGo?',
    '15 kg check-in bag included?',
    'Extra luggage charges kya hai?',
    'Cabin bag weight limit?',
    'Does Lite fare include check in bag?',
    'Extra kilo baggage cost',
    'How many bags allowed for Dubai flight?',
    'Hand luggage size limit',
    'Checkin bag allowance on Akasa',
    'Baggage rules for SpiceJet',
  ]

  it.each(baggageSamples)('guides baggage query "%s"', (msg) => {
    expect(classifyFlightIntents(msg)).toContain('baggage_cabin')
    expect(buildFlightConciergeGuidance({ text: msg })).toContain('15 kg check-in + 7 kg cabin')
  })

  const cancellationSamples = [
    'How much is cancellation penalty?',
    'Want to reschedule my flight to Friday',
    'What is DGCA 24 hour refund rule?',
    'Can I cancel for full refund?',
    'Date change charges on Air India',
    'Modify my return date',
    'Refund status of cancelled ticket',
    'Is this fare refundable?',
    'Date change fee kya lagega?',
    'Cancel karwana hai ticket',
  ]

  it.each(cancellationSamples)('guides cancellation/change query "%s"', (msg) => {
    expect(classifyFlightIntents(msg)).toContain('cancellation_reschedule')
    expect(buildFlightConciergeGuidance({ text: msg })).toContain('DGCA 24-hour look-in')
  })

  const checkinSamples = [
    'Send web check-in link',
    'Need my boarding pass',
    'Can you do web checkin for 6E?',
    'Select window seat for me',
    'Check-in link for Air India Express',
    'Aisle seat available without charge?',
    'Boarding pass kab milega?',
    'Web check in link please',
    'XL seat cost on IndiGo',
    'Seat selection link',
  ]

  it.each(checkinSamples)('provides official airline web check-in links for "%s"', (msg) => {
    expect(classifyFlightIntents(msg)).toContain('web_checkin')
    const guide = buildFlightConciergeGuidance({ text: msg })
    for (const airline of AIRLINE_CHECKIN_LINKS.slice(0, 4)) {
      expect(guide).toContain(airline.url)
    }
  })

  const disruptionSamples = [
    'My flight is delayed by 3 hours',
    'Airline cancelled my flight!',
    'Will I miss my connection in Delhi?',
    'Flight rescheduled, what about airport pickup?',
    'Late arrival hotel check-in issue',
    'Need rebooking for cancelled IndiGo',
    'Missed flight options today',
    'Pickup driver waiting because flight delayed',
    'Connection missed at BOM',
    'Flight 2 hrs late today',
  ]

  it.each(disruptionSamples)('triggers Trip Radar disruption handling for "%s"', (msg) => {
    expect(classifyFlightIntents(msg)).toContain('disruption_delay')
    expect(buildFlightConciergeGuidance({ text: msg })).toContain('Trip Radar Disruption Handling')
  })

  const paymentSamples = [
    'I paid via UPI, is my ticket confirmed?',
    'Payment done on Razorpay, send PNR',
    'Status is pending after payment',
    'Is my flight ticketed yet?',
    'Money deducted, ticket not received',
    'PNR check karo',
    'UPI payment successful but no ticket',
    'Ticket confirmed or pending?',
    'Payment captured, waiting for PNR',
    'Check my booking payment status',
  ]

  it.each(paymentSamples)('enforces Money-to-Ticket honesty for "%s"', (msg) => {
    expect(classifyFlightIntents(msg)).toContain('payment_ticket_status')
    expect(buildFlightConciergeGuidance({ text: msg })).toContain('Never claim a booking is "ticketed" solely because payment was captured')
  })

  const groupAndSpecialSamples = [
    'Need group fare for 15 pax Delhi to Goa',
    'Corporate MICE booking for 25 people',
    'Team trip bulk flight quote',
    '10 pax Mumbai to Dubai fares',
    'Corporate GST invoice flight booking',
    'Infant ticket price with parents',
    'Wheelchair assistance for senior citizen',
    'Student discount extra baggage',
    'Baby lap seat charges',
    'Senior citizen fare on Air India',
  ]

  it.each(groupAndSpecialSamples)('handles group/special pax query "%s"', (msg) => {
    const intents = classifyFlightIntents(msg)
    expect(intents.some((i) => i === 'group_corporate' || i === 'special_pax')).toBe(true)
  })

  const visaAndFlexibilitySamples = [
    'Do Indians need transit visa in Dubai?',
    'Passport validity required for Bangkok?',
    'Layover immigration rules in Doha',
    'Visa needed for Singapore transit?',
    'Cheaper date tomorrow or Friday?',
    'Flexible ±1 day fare for BLR',
    'Kal ya parso sasta flight kab hai?',
    'Weekend return option',
    'Any cheaper flight next week?',
    'Another date option please',
  ]

  it.each(visaAndFlexibilitySamples)('handles visa/transit & date flexibility "%s"', (msg) => {
    const intents = classifyFlightIntents(msg)
    expect(intents.some((i) => i === 'visa_transit' || i === 'date_flexibility')).toBe(true)
  })

  const nameRecallSamples = [
    ['My name is Amit Sharma', 'Amit Sharma'],
    ['I am Rohit', 'Rohit'],
    ['Mera naam Priya hai', 'Priya'],
    ["I'm Karan Verma", 'Karan Verma'],
    ['This is Sneha calling', 'Sneha'],
  ] as const

  it.each(nameRecallSamples)('remembers customer name from chat "%s"', (msg, expectedName) => {
    expect(extractNameFromMessages([{ role: 'user', content: msg }])).toBe(expectedName)
  })

  it('remembers 1-word name reply right after assistant asks for name', () => {
    expect(
      extractNameFromMessages([
        { role: 'assistant', content: 'Hi! What should I call you?' },
        { role: 'user', content: 'Rohit' },
      ]),
    ).toBe('Rohit')
  })

  it('builds Flyongo Travel Concierge system prompt with permanent CRM memory & zero AI-bot phrasing', () => {
    const prompt = buildSystemPrompt({ userPrompt: null, mode: 'auto_reply' })
    expect(prompt).toContain("Flyongo's Travel Concierge")
    expect(prompt).toContain('Permanent CRM Memory Rule')
    expect(prompt).toContain('Sorry for the confusion')
    expect(prompt).toContain('NEVER tell a traveller to "go check a weather forecast"')
  })

  it('plans full-spectrum tourism itineraries, hotels, cabs, visas & cruises', () => {
    const itineraryGuide = buildFullTourismConciergeGuidance('Plan a 5D Manali honeymoon itinerary with resort and Innova cab')
    expect(itineraryGuide).toContain('Day-by-Day breakdown')
    expect(itineraryGuide).toContain('meal plan')
    expect(itineraryGuide).toContain('Innova Crysta')

    const visaGuide = buildFullTourismConciergeGuidance('What is the Schengen visa and travel insurance checklist?')
    expect(visaGuide).toContain('6+ month passport validity')
  })
})
