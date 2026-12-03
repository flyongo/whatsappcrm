export interface MetaTemplateSample {
  id: string
  name: string
  industry: 'Travel' | 'E-Commerce' | 'Healthcare' | 'Education' | 'Lead Qualification' | 'Service Alerts'
  category: 'MARKETING' | 'UTILITY' | 'AUTHENTICATION'
  language: string
  body: string
  footer?: string
  buttons?: string[]
}

export const META_TEMPLATE_LIBRARY: readonly MetaTemplateSample[] = [
  {
    id: 'travel_quote_followup',
    name: 'travel_quote_followup',
    industry: 'Travel',
    category: 'MARKETING',
    language: 'en',
    body: 'Hi {{1}}, your customized {{2}} itinerary quote (₹{{3}}) is ready! Lock in this fare before seats fill up.',
    footer: 'FlyOnGo Travel Desk',
    buttons: ['Confirm Booking', 'Speak to Agent'],
  },
  {
    id: 'flight_pnr_update',
    name: 'flight_pnr_update',
    industry: 'Travel',
    category: 'UTILITY',
    language: 'en',
    body: 'Hello {{1}}, your booking {{2}} is confirmed! PNR: {{3}}. Departure: {{4}}. Have a pleasant journey!',
    footer: 'FlyOnGo Travel Desk',
    buttons: ['Download E-Ticket'],
  },
  {
    id: 'ecom_abandoned_cart',
    name: 'ecom_abandoned_cart',
    industry: 'E-Commerce',
    category: 'MARKETING',
    language: 'en',
    body: 'Hey {{1}}, you left {{2}} in your cart! Complete your order in the next 2 hours to unlock 10% prepaid discount.',
    footer: 'Reply STOP to opt out',
    buttons: ['Complete Checkout'],
  },
  {
    id: 'ecom_cod_verify',
    name: 'ecom_cod_verify',
    industry: 'E-Commerce',
    category: 'UTILITY',
    language: 'en',
    body: 'Hi {{1}}, please confirm your Cash on Delivery order #{{2}} for ₹{{3}} so we can dispatch it today.',
    buttons: ['Confirm CoD', 'Cancel Order'],
  },
  {
    id: 'lead_instant_welcome',
    name: 'lead_instant_welcome',
    industry: 'Lead Qualification',
    category: 'MARKETING',
    language: 'en',
    body: 'Namaste {{1}}! Thanks for submitting your Meta Lead Form for {{2}}. Would you like our specialist to call you or share options right here?',
    buttons: ['Share Options Here', 'Schedule Call'],
  },
  {
    id: 'clinic_appointment_reminder',
    name: 'clinic_appointment_reminder',
    industry: 'Healthcare',
    category: 'UTILITY',
    language: 'en',
    body: 'Reminder: Hi {{1}}, your consultation with {{2}} is scheduled for {{3}} at {{4}}.',
    buttons: ['Confirm Visit', 'Reschedule'],
  },
  {
    id: 'edu_webinar_seat',
    name: 'edu_webinar_seat',
    industry: 'Education',
    category: 'UTILITY',
    language: 'en',
    body: 'Hi {{1}}, your seat for {{2}} on {{3}} is reserved! Tap below to join 10 mins early.',
    buttons: ['Join Session'],
  },
  {
    id: 'service_ticket_resolved',
    name: 'service_ticket_resolved',
    industry: 'Service Alerts',
    category: 'UTILITY',
    language: 'en',
    body: 'Hi {{1}}, your support request #{{2}} has been resolved. Let us know if you need anything else!',
    buttons: ['Rate Experience'],
  },
]
