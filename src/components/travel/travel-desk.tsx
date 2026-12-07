'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BadgePercent,
  BellRing,
  CheckCircle2,
  Compass,
  Copy,
  CreditCard,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plane,
  Play,
  Plus,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useCan } from '@/hooks/use-can';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  BookingStatus,
  FlightOfferSummary,
  NegotiationMode,
  PlatformFeeMode,
  PlatformFeeOverride,
  RouteScope,
  TourPackage,
  TravelBooking,
  TravelFareRule,
} from '@/lib/travel/types';
import type { NegotiatedFareOutcome } from '@/lib/travel/fare-rules';

interface ContactOption {
  id: string;
  name: string | null;
  phone: string;
  email: string | null;
}

const STATUS_BADGE: Record<BookingStatus, string> = {
  inquiry: 'border-border bg-muted text-muted-foreground',
  quoted: 'border-sky-500/40 bg-sky-500/10 text-sky-400',
  awaiting_payment: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-400',
  paid_pending_booking:
    'border-amber-500/50 bg-amber-500/15 text-amber-300 font-semibold',
  ticketed: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400',
  cancelled: 'border-rose-500/40 bg-rose-500/10 text-rose-400',
  refunded: 'border-border bg-muted text-muted-foreground',
};

export function TravelDesk() {
  const t = useTranslations('TravelDesk');
  const { accountId, defaultCurrency } = useAuth();
  const canWrite = useCan('send-messages');

  const [tab, setTab] = useState<'bookings' | 'tours' | 'flights' | 'rules' | 'scheduler'>(
    'bookings',
  );
  const [bookings, setBookings] = useState<TravelBooking[]>([]);
  const [tours, setTours] = useState<TourPackage[]>([]);
  const [rules, setRules] = useState<TravelFareRule[]>([]);
  const [schedQuoteEnabled, setSchedQuoteEnabled] = useState(false);
  const [schedQuoteHours, setSchedQuoteHours] = useState('6');
  const [schedPreEnabled, setSchedPreEnabled] = useState(false);
  const [schedPreHours, setSchedPreHours] = useState('24');
  const [schedCsatEnabled, setSchedCsatEnabled] = useState(false);
  const [schedCsatHours, setSchedCsatHours] = useState('24');
  const [schedNegNudge, setSchedNegNudge] = useState(true);
  const [schedReviewUrl, setSchedReviewUrl] = useState('');
  const [savingScheduler, setSavingScheduler] = useState(false);
  const [runningScheduler, setRunningScheduler] = useState(false);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [conversationsByContact, setConversationsByContact] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Quote booking modal
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [savingBooking, setSavingBooking] = useState(false);
  const [bType, setBType] = useState<'flight' | 'tour'>('flight');
  const [bContactId, setBContactId] = useState('');
  const [bCustomerName, setBCustomerName] = useState('');
  const [bCustomerPhone, setBCustomerPhone] = useState('');
  const [bOrigin, setBOrigin] = useState('');
  const [bDestination, setBDestination] = useState('');
  const [bDepartureDate, setBDepartureDate] = useState('');
  const [bPassengers, setBPassengers] = useState('1');
  const [bTourId, setBTourId] = useState('');
  const [bTravelDate, setBTravelDate] = useState('');
  const [bAmount, setBAmount] = useState('');
  const [bCurrency, setBCurrency] = useState(defaultCurrency || 'INR');
  const [bNotes, setBNotes] = useState('');
  const [bSendLink, setBSendLink] = useState(true);
  const [bLiveOffer, setBLiveOffer] = useState<FlightOfferSummary | null>(null);
  const [bPricingMeta, setBPricingMeta] = useState<{
    quoted_price?: number;
    net_cost_price?: number;
    negotiated_price?: number;
    supplier_provider?: string;
    supplier_connector_id?: string;
  } | null>(null);

  // Payment proof verify modal
  const [proofBooking, setProofBooking] = useState<TravelBooking | null>(null);
  const [proofRef, setProofRef] = useState('');
  const [proofRejectReason, setProofRejectReason] = useState('');
  const [proofSendWhatsapp, setProofSendWhatsapp] = useState(true);

  // Fare rule modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [rName, setRName] = useState('');
  const [rPriority, setRPriority] = useState('10');
  const [rRoutePattern, setRRoutePattern] = useState('*-*');
  const [rRouteScope, setRRouteScope] = useState<RouteScope>('all');
  const [rAirlines, setRAirlines] = useState('');
  const [rQuotedPct, setRQuotedPct] = useState('0');
  const [rQuotedFixed, setRQuotedFixed] = useState('0');
  const [rNegPct, setRNegPct] = useState('3');
  const [rNegFixed, setRNegFixed] = useState('0');
  const [rMinFloor, setRMinFloor] = useState('250');
  const [rMode, setRMode] = useState<NegotiationMode>('lowest_net_across_apis');
  const [rDomAdult, setRDomAdult] = useState('599');
  const [rDomChild, setRDomChild] = useState('599');
  const [rDomInfant, setRDomInfant] = useState('199');
  const [rIntlAdult, setRIntlAdult] = useState('799');
  const [rIntlChild, setRIntlChild] = useState('799');
  const [rIntlInfant, setRIntlInfant] = useState('799');
  const [rPlatformFeeMode, setRPlatformFeeMode] =
    useState<PlatformFeeMode>('full');
  const [rPlatformFeePercent, setRPlatformFeePercent] = useState('100');
  const [rCustomAdult, setRCustomAdult] = useState('299');
  const [rCustomChild, setRCustomChild] = useState('299');
  const [rCustomInfant, setRCustomInfant] = useState('99');
  const [rActive, setRActive] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  // Issue ticket / PNR modal
  const [ticketModalBooking, setTicketModalBooking] =
    useState<TravelBooking | null>(null);
  const [pnr, setPnr] = useState('');
  const [ticketNumber, setTicketNumber] = useState('');
  const [supplierRef, setSupplierRef] = useState('');
  const [voucherUrl, setVoucherUrl] = useState('');
  const [ticketNotes, setTicketNotes] = useState('');
  const [sendTicketWhatsApp, setSendTicketWhatsApp] = useState(true);

  // Quote edit modal
  const [quoteBooking, setQuoteBooking] = useState<TravelBooking | null>(null);
  const [quoteAmount, setQuoteAmount] = useState('');
  const [quoteCurrency, setQuoteCurrency] = useState('INR');
  const [quoteNotes, setQuoteNotes] = useState('');

  // Tour package modal
  const [tourModalOpen, setTourModalOpen] = useState(false);
  const [editingTourId, setEditingTourId] = useState<string | null>(null);
  const [tTitle, setTTitle] = useState('');
  const [tDestination, setTDestination] = useState('');
  const [tDays, setTDays] = useState('4');
  const [tNights, setTNights] = useState('3');
  const [tPrice, setTPrice] = useState('');
  const [tCurrency, setTCurrency] = useState(defaultCurrency || 'INR');
  const [tShortDesc, setTShortDesc] = useState('');
  const [tInclusions, setTInclusions] = useState('');
  const [savingTour, setSavingTour] = useState(false);

  // Flight search state
  const [fOrigin, setFOrigin] = useState('DEL');
  const [fDestination, setFDestination] = useState('BOM');
  const [fDate, setFDate] = useState('');
  const [fAdults, setFAdults] = useState('1');
  const [fChildren, setFChildren] = useState('0');
  const [fInfants, setFInfants] = useState('0');
  const [fCabin, setFCabin] = useState<
    'economy' | 'premium_economy' | 'business' | 'first'
  >('economy');
  const [fNegFeeOption, setFNegFeeOption] = useState<
    'rule_default' | PlatformFeeMode
  >('rule_default');
  const [fNegFeePercent, setFNegFeePercent] = useState('50');
  const [fNegCustomAdult, setFNegCustomAdult] = useState('299');
  const [fNegCustomChild, setFNegCustomChild] = useState('299');
  const [fNegCustomInfant, setFNegCustomInfant] = useState('99');
  const [searchingFlights, setSearchingFlights] = useState(false);
  const [flightOffers, setFlightOffers] = useState<FlightOfferSummary[]>([]);
  const [negotiatingOfferId, setNegotiatingOfferId] = useState<string | null>(
    null,
  );
  const [negotiatedByOfferId, setNegotiatedByOfferId] = useState<
    Record<string, NegotiatedFareOutcome[]>
  >({});
  const [flightSearchMeta, setFlightSearchMeta] = useState<{
    mode?: string;
    connector_name?: string | null;
    error?: string | null;
  } | null>(null);
  const [flightDetailModal, setFlightDetailModal] = useState<{
    open: boolean;
    title: string;
    loading: boolean;
    data: Record<string, unknown> | null;
    error?: string;
  }>({ open: false, title: '', loading: false, data: null });

  const loadAll = useCallback(async () => {
    if (!accountId) return;
    setLoading(true);
    try {
      const supabase = createClient();
      const [bookingsRes, toursRes, rulesRes, schedRes, contactsRes, convsRes] =
        await Promise.all([
          fetch('/api/travel/bookings', { cache: 'no-store' }).then((r) =>
            r.json(),
          ),
          fetch('/api/travel/tours', { cache: 'no-store' }).then((r) =>
            r.json(),
          ),
          fetch('/api/travel/fare-rules', { cache: 'no-store' }).then((r) =>
            r.json(),
          ),
          fetch('/api/travel/scheduler-settings', { cache: 'no-store' }).then((r) =>
            r.json(),
          ),
          supabase
            .from('contacts')
            .select('id, name, phone, email')
            .eq('account_id', accountId)
            .order('created_at', { ascending: false })
            .limit(200),
          supabase
            .from('conversations')
            .select('id, contact_id')
            .eq('account_id', accountId)
            .order('updated_at', { ascending: false })
            .limit(300),
        ]);
      setBookings(bookingsRes.bookings ?? []);
      setTours(toursRes.packages ?? []);
      setRules(rulesRes.rules ?? []);
      if (schedRes?.settings) {
        const s = schedRes.settings;
        setSchedQuoteEnabled(Boolean(s.quote_followup_enabled));
        setSchedQuoteHours(String(s.quote_followup_hours ?? 6));
        setSchedPreEnabled(Boolean(s.pre_departure_enabled));
        setSchedPreHours(String(s.pre_departure_hours ?? 24));
        setSchedCsatEnabled(Boolean(s.post_trip_csat_enabled));
        setSchedCsatHours(String(s.post_trip_csat_hours ?? 24));
        setSchedNegNudge(s.include_negotiation_nudge !== false);
        setSchedReviewUrl(s.google_review_url ?? '');
      }
      setContacts((contactsRes.data as ContactOption[] | null) ?? []);
      const convMap: Record<string, string> = {};
      for (const row of (convsRes.data ?? []) as Array<{
        id: string;
        contact_id: string | null;
      }>) {
        if (row.contact_id && !convMap[row.contact_id]) {
          convMap[row.contact_id] = row.id;
        }
      }
      setConversationsByContact(convMap);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load travel data');
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`travel-bookings-${accountId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'travel_bookings',
          filter: `account_id=eq.${accountId}`,
        },
        () => {
          void loadAll();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [accountId, loadAll]);

  const counts = useMemo(() => {
    const out = {
      paid_pending_booking: 0,
      proof_submitted: 0,
      awaiting_payment: 0,
      inquiry_quoted: 0,
      ticketed: 0,
    };
    for (const b of bookings) {
      if (b.payment_status === 'proof_submitted') out.proof_submitted += 1;
      if (b.status === 'paid_pending_booking') out.paid_pending_booking += 1;
      else if (b.status === 'awaiting_payment') out.awaiting_payment += 1;
      else if (b.status === 'inquiry' || b.status === 'quoted') {
        out.inquiry_quoted += 1;
      } else if (b.status === 'ticketed') out.ticketed += 1;
    }
    return out;
  }, [bookings]);

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings.filter((b) => {
      if (statusFilter === 'proof_submitted') {
        if (b.payment_status !== 'proof_submitted') return false;
      } else if (statusFilter === 'inquiry_quoted') {
        if (b.status !== 'inquiry' && b.status !== 'quoted') return false;
      } else if (statusFilter !== 'all' && b.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        b.booking_ref.toLowerCase().includes(q) ||
        (b.customer_name ?? '').toLowerCase().includes(q) ||
        (b.customer_phone ?? '').toLowerCase().includes(q) ||
        (b.origin ?? '').toLowerCase().includes(q) ||
        (b.destination ?? '').toLowerCase().includes(q) ||
        (b.pnr ?? '').toLowerCase().includes(q)
      );
    });
  }, [bookings, searchQuery, statusFilter]);

  const openNewBooking = (
    offer?: FlightOfferSummary,
    negotiated?: NegotiatedFareOutcome,
  ) => {
    setBLiveOffer(offer ?? null);
    setBPricingMeta(
      negotiated
        ? {
            quoted_price: negotiated.quotedPrice,
            net_cost_price: negotiated.netCost,
            negotiated_price: negotiated.negotiatedPrice,
            supplier_provider: negotiated.supplierProvider,
            supplier_connector_id: negotiated.supplierConnectorId,
          }
        : offer
          ? {
              quoted_price: offer.total_price,
              net_cost_price: offer.net_price ?? offer.base_price,
              supplier_provider: offer.provider,
              supplier_connector_id: offer.connector_id,
            }
          : null,
    );
    setBType('flight');
    setBContactId('');
    setBCustomerName('');
    setBCustomerPhone('');
    setBOrigin(offer?.origin ?? '');
    setBDestination(offer?.destination ?? '');
    setBDepartureDate(
      offer?.departure_at ? offer.departure_at.slice(0, 10) : '',
    );
    const totalSearchPax =
      Math.max(1, Number(fAdults) || 1) +
      Math.max(0, Number(fChildren) || 0) +
      Math.max(0, Number(fInfants) || 0);
    setBPassengers(offer ? String(totalSearchPax) : '1');
    setBTourId(tours[0]?.id ?? '');
    setBTravelDate('');
    setBAmount(
      negotiated
        ? String(negotiated.negotiatedPrice)
        : offer
          ? String(offer.total_price)
          : '',
    );
    setBCurrency(offer?.currency || defaultCurrency || 'INR');
    setBNotes(
      offer
        ? `${offer.airline} ${offer.flight_number} (${offer.departure_at})${
            negotiated
              ? ` — Negotiated from ${offer.currency} ${negotiated.quotedPrice} via ${negotiated.supplierProvider}`
              : ''
          }`
        : '',
    );
    setBSendLink(true);
    setBookingModalOpen(true);
  };

  const handleCreateBooking = async () => {
    setSavingBooking(true);
    try {
      const contact = contacts.find((c) => c.id === bContactId);
      const conversationId = bContactId
        ? conversationsByContact[bContactId] ?? null
        : null;
      const res = await fetch('/api/travel/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          booking_type: bType,
          source: bLiveOffer ? 'live_api' : 'manual',
          contact_id: bContactId || null,
          conversation_id: conversationId,
          customer_name: bCustomerName.trim() || contact?.name || null,
          customer_phone: bCustomerPhone.trim() || contact?.phone || null,
          customer_email: contact?.email || null,
          origin: bType === 'flight' ? bOrigin.trim().toUpperCase() || null : null,
          destination: bDestination.trim() || null,
          departure_date: bType === 'flight' ? bDepartureDate || null : null,
          passengers_count: Math.max(1, Number(bPassengers) || 1),
          flight_offer: bLiveOffer ?? null,
          tour_package_id: bType === 'tour' ? bTourId || null : null,
          travel_start_date: bType === 'tour' ? bTravelDate || null : null,
          travelers_count: Math.max(1, Number(bPassengers) || 1),
          total_amount: Number(bAmount) || 0,
          currency: bCurrency.trim().toUpperCase() || 'INR',
          quoted_price: bPricingMeta?.quoted_price ?? null,
          net_cost_price: bPricingMeta?.net_cost_price ?? null,
          negotiated_price: bPricingMeta?.negotiated_price ?? null,
          supplier_provider: bPricingMeta?.supplier_provider ?? null,
          supplier_connector_id: bPricingMeta?.supplier_connector_id ?? null,
          agent_notes: bNotes.trim() || null,
          create_deal: true,
          send_whatsapp_link: bSendLink && (Number(bAmount) || 0) > 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create booking');
      toast.success(t('bookingCreated'));
      setBookingModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create booking');
    } finally {
      setSavingBooking(false);
    }
  };

  const runBookingAction = async (
    id: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => {
    setBusyId(id);
    try {
      const res = await fetch(`/api/travel/bookings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed');
      toast.success(successMsg);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveScheduler = async () => {
    setSavingScheduler(true);
    try {
      const res = await fetch('/api/travel/scheduler-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quote_followup_enabled: schedQuoteEnabled,
          quote_followup_hours: Math.max(1, Number(schedQuoteHours) || 6),
          pre_departure_enabled: schedPreEnabled,
          pre_departure_hours: Math.max(1, Number(schedPreHours) || 24),
          post_trip_csat_enabled: schedCsatEnabled,
          post_trip_csat_hours: Math.max(1, Number(schedCsatHours) || 24),
          include_negotiation_nudge: schedNegNudge,
          google_review_url: schedReviewUrl.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save reminders');
      toast.success(t('schedulerSaved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingScheduler(false);
    }
  };

  const handleRunSchedulerNow = async () => {
    setRunningScheduler(true);
    try {
      const res = await fetch('/api/travel/scheduler-settings', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Run failed');
      toast.success(
        t('schedulerRan', {
          quotes: data.quoteFollowupsSent ?? 0,
          departures: data.preDepartureSent ?? 0,
          csat: data.postTripSent ?? 0,
        }),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Run failed');
    } finally {
      setRunningScheduler(false);
    }
  };

  const openTicketModal = (b: TravelBooking) => {
    setTicketModalBooking(b);
    setPnr(b.pnr ?? '');
    setTicketNumber(b.ticket_number ?? '');
    setSupplierRef(b.supplier_ref ?? '');
    setVoucherUrl(b.voucher_url ?? '');
    setTicketNotes(b.agent_notes ?? '');
    setSendTicketWhatsApp(true);
  };

  const handleIssueTicket = async () => {
    if (!ticketModalBooking) return;
    await runBookingAction(
      ticketModalBooking.id,
      {
        action: 'issue_ticket',
        pnr,
        ticket_number: ticketNumber,
        supplier_ref: supplierRef,
        voucher_url: voucherUrl,
        agent_notes: ticketNotes,
        send_whatsapp: sendTicketWhatsApp,
      },
      t('ticketIssued'),
    );
    setTicketModalBooking(null);
  };

  const openQuoteModal = (b: TravelBooking) => {
    setQuoteBooking(b);
    setQuoteAmount(String(b.total_amount ?? 0));
    setQuoteCurrency(b.currency || defaultCurrency || 'INR');
    setQuoteNotes(b.agent_notes ?? '');
  };

  const handleSaveQuote = async () => {
    if (!quoteBooking) return;
    await runBookingAction(
      quoteBooking.id,
      {
        total_amount: Number(quoteAmount) || 0,
        currency: quoteCurrency,
        agent_notes: quoteNotes,
        status:
          quoteBooking.status === 'inquiry' && (Number(quoteAmount) || 0) > 0
            ? 'quoted'
            : quoteBooking.status,
      },
      t('quoteUpdated'),
    );
    setQuoteBooking(null);
  };

  const openCreateTour = () => {
    setEditingTourId(null);
    setTTitle('');
    setTDestination('');
    setTDays('4');
    setTNights('3');
    setTPrice('');
    setTCurrency(defaultCurrency || 'INR');
    setTShortDesc('');
    setTInclusions('');
    setTourModalOpen(true);
  };

  const openEditTour = (pkg: TourPackage) => {
    setEditingTourId(pkg.id);
    setTTitle(pkg.title);
    setTDestination(pkg.destination);
    setTDays(String(pkg.duration_days));
    setTNights(String(pkg.duration_nights));
    setTPrice(String(pkg.price_amount));
    setTCurrency(pkg.currency);
    setTShortDesc(pkg.short_description ?? '');
    setTInclusions(pkg.inclusions ?? '');
    setTourModalOpen(true);
  };

  const handleSaveTour = async () => {
    if (!tTitle.trim() || !tDestination.trim()) {
      toast.error(t('tourFieldsRequired'));
      return;
    }
    setSavingTour(true);
    try {
      const res = await fetch(
        editingTourId ? `/api/travel/tours/${editingTourId}` : '/api/travel/tours',
        {
          method: editingTourId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: tTitle.trim(),
            destination: tDestination.trim(),
            duration_days: Number(tDays) || 1,
            duration_nights: Number(tNights) || 0,
            price_amount: Number(tPrice) || 0,
            currency: tCurrency.trim().toUpperCase() || 'INR',
            short_description: tShortDesc.trim() || null,
            inclusions: tInclusions.trim() || null,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save package');
      toast.success(editingTourId ? t('tourUpdated') : t('tourCreated'));
      setTourModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save package');
    } finally {
      setSavingTour(false);
    }
  };

  const handleToggleTour = async (pkg: TourPackage, next: boolean) => {
    try {
      const res = await fetch(`/api/travel/tours/${pkg.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      });
      if (!res.ok) throw new Error('Update failed');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDeleteTour = async (id: string) => {
    try {
      const res = await fetch(`/api/travel/tours/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      toast.success(t('tourDeleted'));
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const openProofModal = (b: TravelBooking) => {
    setProofBooking(b);
    setProofRef(b.payment_reference ?? '');
    setProofRejectReason('');
    setProofSendWhatsapp(true);
  };

  const handleVerifyProof = async (decision: 'approve' | 'reject') => {
    if (!proofBooking) return;
    await runBookingAction(
      proofBooking.id,
      {
        action: 'verify_payment_proof',
        decision,
        payment_reference: proofRef.trim() || undefined,
        rejection_reason: proofRejectReason.trim() || undefined,
        send_whatsapp: proofSendWhatsapp,
      },
      decision === 'approve' ? t('proofApproved') : t('proofRejected'),
    );
    setProofBooking(null);
  };

  const openCreateRule = () => {
    setEditingRuleId(null);
    setRName('');
    setRPriority('10');
    setRRoutePattern('*-*');
    setRRouteScope('all');
    setRAirlines('');
    setRQuotedPct('0');
    setRQuotedFixed('0');
    setRNegPct('3');
    setRNegFixed('0');
    setRMinFloor('250');
    setRMode('lowest_net_across_apis');
    setRDomAdult('599');
    setRDomChild('599');
    setRDomInfant('199');
    setRIntlAdult('799');
    setRIntlChild('799');
    setRIntlInfant('799');
    setRPlatformFeeMode('full');
    setRPlatformFeePercent('100');
    setRCustomAdult('299');
    setRCustomChild('299');
    setRCustomInfant('99');
    setRActive(true);
    setRuleModalOpen(true);
  };

  const openEditRule = (r: TravelFareRule) => {
    setEditingRuleId(r.id);
    setRName(r.name);
    setRPriority(String(r.priority));
    setRRoutePattern(r.route_pattern);
    setRRouteScope(r.route_scope ?? 'all');
    setRAirlines((r.airline_codes ?? []).join(', '));
    setRQuotedPct(String(r.quoted_markup_percent));
    setRQuotedFixed(String(r.quoted_markup_fixed));
    setRNegPct(String(r.negotiated_markup_percent));
    setRNegFixed(String(r.negotiated_markup_fixed));
    setRMinFloor(String(r.min_profit_floor));
    setRMode(r.negotiation_mode);
    setRDomAdult(String(r.domestic_adult_platform_fee ?? 599));
    setRDomChild(String(r.domestic_child_platform_fee ?? 599));
    setRDomInfant(String(r.domestic_infant_platform_fee ?? 199));
    setRIntlAdult(String(r.international_adult_platform_fee ?? 799));
    setRIntlChild(String(r.international_child_platform_fee ?? 799));
    setRIntlInfant(String(r.international_infant_platform_fee ?? 799));
    setRPlatformFeeMode(r.platform_fee_mode ?? 'full');
    setRPlatformFeePercent(String(r.platform_fee_percent ?? 100));
    setRCustomAdult(String(r.custom_adult_platform_fee ?? 299));
    setRCustomChild(String(r.custom_child_platform_fee ?? 299));
    setRCustomInfant(String(r.custom_infant_platform_fee ?? 99));
    setRActive(r.is_active);
    setRuleModalOpen(true);
  };

  const handleSaveRule = async () => {
    if (!rName.trim()) {
      toast.error(t('ruleNameRequired'));
      return;
    }
    setSavingRule(true);
    try {
      const payload = {
        name: rName.trim(),
        priority: Number(rPriority) || 100,
        route_pattern: rRoutePattern.trim().toUpperCase() || '*-*',
        route_scope: rRouteScope,
        airline_codes: rAirlines
          .split(',')
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
        quoted_markup_percent: Number(rQuotedPct) || 0,
        quoted_markup_fixed: Number(rQuotedFixed) || 0,
        negotiated_markup_percent: Number(rNegPct) || 0,
        negotiated_markup_fixed: Number(rNegFixed) || 0,
        min_profit_floor: Number(rMinFloor) || 0,
        negotiation_mode: rMode,
        domestic_adult_platform_fee: Number(rDomAdult) || 0,
        domestic_child_platform_fee: Number(rDomChild) || 0,
        domestic_infant_platform_fee: Number(rDomInfant) || 0,
        international_adult_platform_fee: Number(rIntlAdult) || 0,
        international_child_platform_fee: Number(rIntlChild) || 0,
        international_infant_platform_fee: Number(rIntlInfant) || 0,
        platform_fee_mode: rPlatformFeeMode,
        platform_fee_percent: Number(rPlatformFeePercent) || 0,
        custom_adult_platform_fee: Number(rCustomAdult) || 0,
        custom_child_platform_fee: Number(rCustomChild) || 0,
        custom_infant_platform_fee: Number(rCustomInfant) || 0,
        is_active: rActive,
      };
      const res = await fetch(
        editingRuleId
          ? `/api/travel/fare-rules/${editingRuleId}`
          : '/api/travel/fare-rules',
        {
          method: editingRuleId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save rule');
      toast.success(editingRuleId ? t('ruleUpdated') : t('ruleCreated'));
      setRuleModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save rule');
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (r: TravelFareRule, next: boolean) => {
    try {
      const res = await fetch(`/api/travel/fare-rules/${r.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      });
      if (!res.ok) throw new Error('Update failed');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      const res = await fetch(`/api/travel/fare-rules/${id}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      toast.success(t('ruleDeleted'));
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleSearchFlights = async () => {
    if (!fOrigin.trim() || !fDestination.trim() || !fDate) {
      toast.error(t('flightSearchFieldsRequired'));
      return;
    }
    const adults = Math.max(1, Number(fAdults) || 1);
    const children = Math.max(0, Number(fChildren) || 0);
    const infants = Math.max(0, Number(fInfants) || 0);
    setSearchingFlights(true);
    setFlightOffers([]);
    setNegotiatedByOfferId({});
    try {
      const res = await fetch('/api/travel/flights/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin: fOrigin.trim(),
          destination: fDestination.trim(),
          departure_date: fDate,
          adults,
          children,
          infants,
          passengers: adults + children + infants,
          cabin_class: fCabin,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      setFlightOffers(data.offers ?? []);
      setFlightSearchMeta({
        mode: data.mode,
        connector_name: data.connector_name,
        error: data.error,
      });
      if (data.error) toast.error(data.error);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Flight search failed');
    } finally {
      setSearchingFlights(false);
    }
  };

  const handleNegotiateOffer = async (offer: FlightOfferSummary) => {
    if (!fDate) {
      toast.error(t('flightSearchFieldsRequired'));
      return;
    }
    const adults = Math.max(1, Number(fAdults) || 1);
    const children = Math.max(0, Number(fChildren) || 0);
    const infants = Math.max(0, Number(fInfants) || 0);
    const platform_fee_override: PlatformFeeOverride | undefined =
      fNegFeeOption === 'rule_default'
        ? undefined
        : {
            mode: fNegFeeOption,
            percent:
              fNegFeeOption === 'percentage'
                ? Math.max(0, Number(fNegFeePercent) || 0)
                : undefined,
            custom_adult:
              fNegFeeOption === 'custom_amount'
                ? Math.max(0, Number(fNegCustomAdult) || 0)
                : undefined,
            custom_child:
              fNegFeeOption === 'custom_amount'
                ? Math.max(0, Number(fNegCustomChild) || 0)
                : undefined,
            custom_infant:
              fNegFeeOption === 'custom_amount'
                ? Math.max(0, Number(fNegCustomInfant) || 0)
                : undefined,
          };
    setNegotiatingOfferId(offer.id);
    try {
      const res = await fetch('/api/travel/flights/negotiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoted_offer: offer,
          departure_date: fDate,
          adults,
          children,
          infants,
          passengers: adults + children + infants,
          cabin_class: fCabin,
          currency: offer.currency,
          platform_fee_override,
        }),
      });
      const data = (await res.json()) as {
        outcome?: NegotiatedFareOutcome | null;
        outcomes?: NegotiatedFareOutcome[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Negotiation failed');
      const allOutcomes =
        data.outcomes && data.outcomes.length > 0
          ? data.outcomes
          : data.outcome
            ? [data.outcome]
            : [];
      if (allOutcomes.length === 0) {
        toast.info(t('noBetterNetFareFound'));
        return;
      }
      setNegotiatedByOfferId((prev) => ({
        ...prev,
        [offer.id]: allOutcomes,
      }));
      toast.success(
        t('negotiatedFareReady', {
          currency: offer.currency,
          price: allOutcomes[0].negotiatedPrice.toLocaleString(),
        }),
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : 'Failed to negotiate fare',
      );
    } finally {
      setNegotiatingOfferId(null);
    }
  };

  const handleInspectFlightDetail = async (
    offer: FlightOfferSummary,
    action: 'fare_rule' | 'reprice' | 'ssr' | 'seatmap',
  ) => {
    const raw = (offer.raw_offer ?? {}) as Record<string, unknown>;
    const searchKey = typeof raw.Search_Key === 'string' ? raw.Search_Key : '';
    const flightKey = typeof raw.Flight_Key === 'string' ? raw.Flight_Key : '';
    const fareId = typeof raw.Fare_Id === 'string' ? raw.Fare_Id : undefined;
    if (!offer.connector_id || !searchKey || !flightKey) {
      toast.error('Live Travelogy Search_Key / Flight_Key not available on this offer.');
      return;
    }
    const labels: Record<typeof action, string> = {
      fare_rule: `Live Fare Rules · ${offer.flight_number}`,
      reprice: `Live Fare Reprice · ${offer.flight_number}`,
      ssr: `Live SSR (Meals / Baggage) · ${offer.flight_number}`,
      seatmap: `Live Seat Map · ${offer.flight_number}`,
    };
    setFlightDetailModal({
      open: true,
      title: labels[action],
      loading: true,
      data: null,
    });
    try {
      const res = await fetch('/api/travel/flights/details', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          connector_id: offer.connector_id,
          action,
          search_key: searchKey,
          flight_key: flightKey,
          fare_id: fareId,
        }),
      });
      const json = (await res.json()) as {
        data?: Record<string, unknown>;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Failed to fetch flight details');
      setFlightDetailModal({
        open: true,
        title: labels[action],
        loading: false,
        data: json.data ?? null,
      });
    } catch (err) {
      setFlightDetailModal({
        open: true,
        title: labels[action],
        loading: false,
        data: null,
        error: err instanceof Error ? err.message : 'Request failed',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/settings?tab=connectors">
            <Button type="button" variant="outline" size="sm">
              <Settings2 className="mr-1.5 h-4 w-4" />
              {t('configureConnectors')}
            </Button>
          </Link>
          {canWrite && (
            <Button
              type="button"
              size="sm"
              onClick={() => openNewBooking()}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              {t('newBookingButton')}
            </Button>
          )}
        </div>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="border-amber-500/30 bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            {t('kpiPaidPending')}
          </p>
          <p className="mt-1 text-2xl font-bold text-amber-300">
            {counts.paid_pending_booking}
          </p>
        </Card>
        <Card
          onClick={() => {
            setTab('bookings');
            setStatusFilter('proof_submitted');
          }}
          className="cursor-pointer border-sky-500/30 bg-card p-4 transition-colors hover:border-sky-400/60"
        >
          <p className="text-xs font-medium text-muted-foreground">
            {t('kpiProofToVerify')}
          </p>
          <p className="mt-1 text-2xl font-bold text-sky-400">
            {counts.proof_submitted}
          </p>
        </Card>
        <Card className="border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            {t('kpiAwaitingPayment')}
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {counts.awaiting_payment}
          </p>
        </Card>
        <Card className="border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            {t('kpiInquiries')}
          </p>
          <p className="mt-1 text-2xl font-bold text-foreground">
            {counts.inquiry_quoted}
          </p>
        </Card>
        <Card className="border-border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">
            {t('kpiTicketed')}
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">
            {counts.ticketed}
          </p>
        </Card>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-border pb-2">
        <Button
          type="button"
          variant={tab === 'bookings' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setTab('bookings')}
        >
          <Ticket className="mr-1.5 h-4 w-4" />
          {t('tabBookings')}
        </Button>
        <Button
          type="button"
          variant={tab === 'tours' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setTab('tours')}
        >
          <Compass className="mr-1.5 h-4 w-4" />
          {t('tabTours')}
        </Button>
        <Button
          type="button"
          variant={tab === 'flights' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setTab('flights')}
        >
          <Plane className="mr-1.5 h-4 w-4" />
          {t('tabLiveFlights')}
        </Button>
        <Button
          type="button"
          variant={tab === 'rules' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setTab('rules')}
        >
          <SlidersHorizontal className="mr-1.5 h-4 w-4" />
          {t('tabFareRules')}
        </Button>
        <Button
          type="button"
          variant={tab === 'scheduler' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => setTab('scheduler')}
        >
          <BellRing className="mr-1.5 h-4 w-4" />
          {t('tabAutoReminders')}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          {t('loading')}
        </div>
      ) : tab === 'bookings' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['all', t('filterAll')],
                ['proof_submitted', t('filterVerifyProof')],
                ['paid_pending_booking', t('filterPaidPending')],
                ['awaiting_payment', t('filterAwaitingPayment')],
                ['inquiry_quoted', t('filterInquiries')],
                ['ticketed', t('filterTicketed')],
                ['cancelled', 'Cancelled'],
                ['refunded', 'Refunded'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    statusFilter === key
                      ? 'border-primary bg-primary/15 text-primary'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="pl-8 text-sm"
              />
            </div>
          </div>

          {filteredBookings.length === 0 ? (
            <Card className="border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
              {t('noBookings')}
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredBookings.map((b) => (
                <Card
                  key={b.id}
                  className="border-border bg-card flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {b.booking_type === 'flight' ? (
                        <Plane className="h-4 w-4 text-sky-400" />
                      ) : (
                        <Compass className="h-4 w-4 text-emerald-400" />
                      )}
                      <span className="font-mono text-sm font-semibold text-foreground">
                        {b.booking_ref}
                      </span>
                      <Badge
                        variant="outline"
                        className={STATUS_BADGE[b.status]}
                      >
                        {t(`statuses.${b.status}`)}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {b.source}
                      </Badge>
                      <span className="text-sm font-medium text-foreground">
                        {b.currency} {Number(b.total_amount).toLocaleString()}
                      </span>
                    </div>

                    <div className="text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {b.customer_name || b.customer_phone || t('unnamedCustomer')}
                      </span>
                      {b.customer_phone ? ` (${b.customer_phone})` : ''}
                      {' · '}
                      {b.booking_type === 'flight'
                        ? `${b.origin || '?'} → ${b.destination || '?'}${b.departure_date ? ` · ${b.departure_date}` : ''} · ${b.passengers_count} pax`
                        : `${String((b.tour_snapshot as { title?: string } | null)?.title ?? b.destination ?? 'Tour')}${b.travel_start_date ? ` · ${b.travel_start_date}` : ''} · ${b.travelers_count} pax`}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>
                        {t('paymentStatusLabel')}:{' '}
                        <strong
                          className={
                            b.payment_status === 'proof_submitted'
                              ? 'text-sky-400'
                              : 'text-foreground'
                          }
                        >
                          {b.payment_status}
                        </strong>
                      </span>
                      {b.payment_screenshot_url && (
                        <button
                          type="button"
                          onClick={() => openProofModal(b)}
                          className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                        >
                          <ImageIcon className="h-3 w-3" />
                          {t('viewScreenshot')}
                        </button>
                      )}
                      {b.supplier_provider && (
                        <span>
                          API:{' '}
                          <strong className="text-foreground">
                            {b.supplier_provider}
                          </strong>
                        </span>
                      )}
                      {b.quoted_price != null && (
                        <span>
                          Quoted:{' '}
                          <strong className="text-foreground">
                            {b.currency} {Number(b.quoted_price).toLocaleString()}
                          </strong>
                        </span>
                      )}
                      {b.net_cost_price != null && (
                        <span>
                          Net:{' '}
                          <strong className="text-foreground">
                            {b.currency}{' '}
                            {Number(b.net_cost_price).toLocaleString()}
                          </strong>
                        </span>
                      )}
                      {b.payment_link_url && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(
                              b.payment_link_url!,
                            );
                            toast.success(t('paymentLinkCopied'));
                          }}
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <Copy className="h-3 w-3" />
                          {t('copyPaymentLink')}
                        </button>
                      )}
                      {b.pnr && (
                        <span className="font-mono text-emerald-400">
                          PNR: {b.pnr}
                        </span>
                      )}
                      {b.ticket_number && (
                        <span className="font-mono text-emerald-400">
                          Ticket: {b.ticket_number}
                        </span>
                      )}
                      {b.voucher_url && (
                        <a
                          href={b.voucher_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          <ExternalLink className="h-3 w-3" />
                          {t('voucherLink')}
                        </a>
                      )}
                    </div>
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busyId === b.id}
                        onClick={() => openQuoteModal(b)}
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        {t('quoteButton')}
                      </Button>

                      {(() => {
                        const convId =
                          b.conversation_id ||
                          (b.contact_id ? conversationsByContact[b.contact_id] : undefined);
                        if (!convId) return null;
                        return (
                          <a
                            href={`/inbox?c=${encodeURIComponent(convId)}`}
                            className="inline-flex h-8 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            Open Chat
                          </a>
                        );
                      })()}

                      {b.payment_status !== 'paid' &&
                        Number(b.total_amount) > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busyId === b.id}
                            onClick={() =>
                              void runBookingAction(
                                b.id,
                                { action: 'send_payment_link', send_whatsapp: true },
                                t('paymentLinkSent'),
                              )
                            }
                          >
                            <Send className="mr-1.5 h-3.5 w-3.5" />
                            {t('sendPaymentLinkButton')}
                          </Button>
                        )}

                      {b.payment_status === 'proof_submitted' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-sky-500/50 text-sky-300 hover:bg-sky-500/15"
                          disabled={busyId === b.id}
                          onClick={() => openProofModal(b)}
                        >
                          <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                          {t('verifyProofButton')}
                        </Button>
                      )}

                      {b.payment_status !== 'paid' && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyId === b.id}
                          onClick={() =>
                            void runBookingAction(
                              b.id,
                              { action: 'mark_paid', payment_provider: 'manual' },
                              t('markedPaid'),
                            )
                          }
                        >
                          <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                          {t('markPaidButton')}
                        </Button>
                      )}

                      {b.status !== 'ticketed' && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyId === b.id}
                          onClick={() => openTicketModal(b)}
                        >
                          <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                          {t('issueTicketButton')}
                        </Button>
                      )}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'tours' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{t('toursHelp')}</p>
            {canWrite && (
              <Button type="button" size="sm" onClick={openCreateTour}>
                <Plus className="mr-1.5 h-4 w-4" />
                {t('addTourButton')}
              </Button>
            )}
          </div>

          {tours.length === 0 ? (
            <Card className="border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
              {t('noTours')}
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {tours.map((pkg) => (
                <Card
                  key={pkg.id}
                  className="border-border bg-card flex flex-col justify-between gap-3 p-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-foreground">
                          {pkg.title}
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          {pkg.destination} · {pkg.duration_days}D/
                          {pkg.duration_nights}N
                        </p>
                      </div>
                      <Badge variant="outline">
                        {pkg.currency} {Number(pkg.price_amount).toLocaleString()}
                      </Badge>
                    </div>
                    {pkg.short_description && (
                      <p className="text-xs text-muted-foreground">
                        {pkg.short_description}
                      </p>
                    )}
                    {pkg.inclusions && (
                      <p className="text-xs text-muted-foreground">
                        <strong className="text-foreground">
                          {t('inclusionsLabel')}:
                        </strong>{' '}
                        {pkg.inclusions}
                      </p>
                    )}
                  </div>

                  {canWrite && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={pkg.is_active}
                          onCheckedChange={(v) => void handleToggleTour(pkg, v)}
                        />
                        <span className="text-xs text-muted-foreground">
                          {pkg.is_active ? t('activeLabel') : t('inactiveLabel')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setBLiveOffer(null);
                            setBPricingMeta(null);
                            setBType('tour');
                            setBTourId(pkg.id);
                            setBAmount(String(pkg.price_amount));
                            setBCurrency(pkg.currency || defaultCurrency || 'INR');
                            setBNotes(`Tour: ${pkg.title} (${pkg.destination})`);
                            setBookingModalOpen(true);
                          }}
                        >
                          Book Tour
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditTour(pkg)}
                        >
                          {t('editButton')}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (window.confirm(`Delete tour "${pkg.title}"?`)) {
                              void handleDeleteTour(pkg.id);
                            }
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground" />
                        </Button>
                      </div>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'flights' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground mr-1">
              Flight Flow:
            </span>
            <Badge variant="secondary" className="text-[10px]">
              1. Regular Fare + Platform Fee
            </Badge>
            <span>→</span>
            <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
              2. Negotiate for Flyongo Deal Fare (All Nett APIs)
            </Badge>
            <span>→</span>
            <Badge variant="outline" className="text-[10px]">
              3. FareRule / Reprice / SSR / SeatMap
            </Badge>
            <span>→</span>
            <Badge variant="outline" className="text-[10px]">
              4. Book &amp; Collect Payment
            </Badge>
          </div>
          <Card className="border-border bg-card p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('originLabel')}
                </label>
                <Input
                  value={fOrigin}
                  onChange={(e) => setFOrigin(e.target.value.toUpperCase())}
                  placeholder="DEL"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('destinationLabel')}
                </label>
                <Input
                  value={fDestination}
                  onChange={(e) => setFDestination(e.target.value.toUpperCase())}
                  placeholder="BOM"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('departureDateLabel')}
                </label>
                <Input
                  type="date"
                  value={fDate}
                  onChange={(e) => setFDate(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Adults (12y+)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={9}
                  value={fAdults}
                  onChange={(e) => setFAdults(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Children (2–11y)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={8}
                  value={fChildren}
                  onChange={(e) => setFChildren(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Infants (&lt;2y)
                </label>
                <Input
                  type="number"
                  min={0}
                  max={4}
                  value={fInfants}
                  onChange={(e) => setFInfants(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground">
                    {t('cabinLabel')}:
                  </label>
                  <select
                    value={fCabin}
                    onChange={(e) =>
                      setFCabin(
                        e.target.value as
                          | 'economy'
                          | 'premium_economy'
                          | 'business'
                          | 'first',
                      )
                    }
                    className="rounded-md border border-border bg-muted px-2 py-1 text-base sm:text-xs"
                  >
                    <option value="economy">Economy</option>
                    <option value="premium_economy">Premium Economy</option>
                    <option value="business">Business</option>
                    <option value="first">First</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-muted-foreground">
                    Layer 2 Platform Fee:
                  </label>
                  <select
                    value={fNegFeeOption}
                    onChange={(e) =>
                      setFNegFeeOption(
                        e.target.value as 'rule_default' | PlatformFeeMode,
                      )
                    }
                    className="rounded-md border border-border bg-muted px-2 py-1 text-base sm:text-xs"
                  >
                    <option value="rule_default">Rule Default</option>
                    <option value="full">Full Platform Fee (100%)</option>
                    <option value="percentage">% of Platform Fee</option>
                    <option value="custom_amount">
                      Custom per Adult / Child / Infant
                    </option>
                    <option value="waive">Waive Platform Fee (0)</option>
                  </select>
                  {fNegFeeOption === 'percentage' && (
                    <div className="flex items-center gap-1">
                      <Input
                        type="number"
                        min={0}
                        max={200}
                        value={fNegFeePercent}
                        onChange={(e) => setFNegFeePercent(e.target.value)}
                        className="h-7 w-16 text-xs"
                      />
                      <span className="text-xs text-muted-foreground">%</span>
                    </div>
                  )}
                  {fNegFeeOption === 'custom_amount' && (
                    <div className="flex items-center gap-1.5 text-xs">
                      <Input
                        type="number"
                        min={0}
                        value={fNegCustomAdult}
                        onChange={(e) => setFNegCustomAdult(e.target.value)}
                        className="h-7 w-16 text-xs"
                        placeholder="Adult"
                        title="Custom Adult Fee"
                      />
                      <Input
                        type="number"
                        min={0}
                        value={fNegCustomChild}
                        onChange={(e) => setFNegCustomChild(e.target.value)}
                        className="h-7 w-16 text-xs"
                        placeholder="Child"
                        title="Custom Child Fee"
                      />
                      <Input
                        type="number"
                        min={0}
                        value={fNegCustomInfant}
                        onChange={(e) => setFNegCustomInfant(e.target.value)}
                        className="h-7 w-16 text-xs"
                        placeholder="Infant"
                        title="Custom Infant Fee"
                      />
                    </div>
                  )}
                </div>

                {flightSearchMeta?.connector_name && (
                  <span className="text-xs text-muted-foreground">
                    {t('usingConnector', { name: flightSearchMeta.connector_name })}
                  </span>
                )}
              </div>

              <Button
                type="button"
                disabled={searchingFlights}
                onClick={() => void handleSearchFlights()}
              >
                {searchingFlights ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Search className="mr-2 h-4 w-4" />
                )}
                {t('searchFlightsButton')}
              </Button>
            </div>
          </Card>

          {flightSearchMeta?.mode === 'offline' && (
            <Card className="border-amber-500/30 bg-card p-4 text-sm text-muted-foreground">
              {t('noFlightApiHint')}
            </Card>
          )}

          {flightOffers.length > 0 && (
            <div className="space-y-2.5">
              {flightOffers.map((offer) => {
                const negList = negotiatedByOfferId[offer.id] ?? [];
                const bestNeg = negList[0];
                return (
                  <Card
                    key={offer.id}
                    className="border-border bg-card flex flex-col gap-3 p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">
                            {offer.airline} · {offer.flight_number}
                          </span>
                          <Badge variant="secondary" className="text-[11px]">
                            Regular / Standard Fare
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            {offer.stops === 0
                              ? 'Non-stop'
                              : `${offer.stops} stop${offer.stops > 1 ? 's' : ''}`}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            {offer.connector_name || offer.provider}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {offer.origin} ({offer.departure_at}) → {offer.destination}{' '}
                          ({offer.arrival_at})
                          {offer.duration ? ` · ${offer.duration}` : ''}
                        </p>
                        {offer.fare_breakdown && (
                          <p className="text-[11px] text-muted-foreground">
                            Layer 1 ({offer.fare_breakdown.route_scope}): Base{' '}
                            {offer.currency}{' '}
                            {offer.fare_breakdown.base_fare.toLocaleString()} +
                            Platform Fee {offer.currency}{' '}
                            {offer.fare_breakdown.platform_fee_total.toLocaleString()}{' '}
                            ({offer.fare_breakdown.passengers.adults}A
                            {offer.fare_breakdown.passengers.children > 0
                              ? `/${offer.fare_breakdown.passengers.children}C`
                              : ''}
                            {offer.fare_breakdown.passengers.infants > 0
                              ? `/${offer.fare_breakdown.passengers.infants}I`
                              : ''}
                            )
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="text-right">
                          <p className="text-base font-bold text-foreground">
                            {offer.currency} {offer.total_price.toLocaleString()}
                          </p>
                          {offer.total_price > offer.base_price && (
                            <p className="text-[11px] text-muted-foreground">
                              Base {offer.currency}{' '}
                              {offer.base_price.toLocaleString()}
                            </p>
                          )}
                        </div>
                        {canWrite && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="bg-gradient-to-r from-indigo-600 to-emerald-600 text-white hover:from-indigo-500 hover:to-emerald-500 shadow-sm"
                              disabled={negotiatingOfferId === offer.id}
                              onClick={() => void handleNegotiateOffer(offer)}
                            >
                              {negotiatingOfferId === offer.id ? (
                                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <BadgePercent className="mr-1.5 h-3.5 w-3.5" />
                              )}
                              Negotiate for Flyongo Deal Fare
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                bestNeg
                                  ? openNewBooking(bestNeg.bestNetOffer, bestNeg)
                                  : openNewBooking(offer)
                              }
                            >
                              {bestNeg
                                ? t('bookNegotiatedButton')
                                : t('bookOfferButton')}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {negList.length > 0 && (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <span className="flex items-center gap-1.5">
                            <BadgePercent className="h-3.5 w-3.5" />
                            Flyongo Deal Fares — {negList.length} Nett API Option
                            {negList.length > 1 ? 's' : ''}
                          </span>
                          <span className="text-[11px] font-normal text-muted-foreground">
                            Sorted lowest final fare first
                          </span>
                        </div>
                        <div className="space-y-1.5">
                          {negList.map((neg, idx) => (
                            <div
                              key={`${neg.bestNetOffer.id}-${idx}`}
                              className="flex flex-col gap-2 rounded-md border border-border/70 bg-background/80 px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="space-y-0.5 text-xs">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {idx === 0 && (
                                    <Badge className="bg-emerald-600 text-white text-[10px] h-4 px-1.5">
                                      Best Deal
                                    </Badge>
                                  )}
                                  <span className="font-medium text-foreground">
                                    {neg.bestNetOffer.airline} ·{' '}
                                    {neg.supplierConnectorName ||
                                      neg.supplierProvider}
                                  </span>
                                  {neg.ruleName && (
                                    <Badge
                                      variant="outline"
                                      className="text-[10px] h-4 px-1.5"
                                    >
                                      {neg.ruleName}
                                    </Badge>
                                  )}
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                  {neg.breakdown
                                    ? `Nett ${offer.currency} ${neg.breakdown.base_fare.toLocaleString()} + Flyongo Service ${offer.currency} ${neg.breakdown.flyongo_service_fee.toLocaleString()} + Platform/Conv. ${offer.currency} ${neg.breakdown.platform_fee_total.toLocaleString()} (${neg.breakdown.platform_fee_mode})`
                                    : `Nett ${offer.currency} ${neg.netCost.toLocaleString()}`}
                                  {neg.savings > 0 &&
                                    ` · Saves ${offer.currency} ${neg.savings.toLocaleString()}`}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                                  {offer.currency}{' '}
                                  {neg.negotiatedPrice.toLocaleString()}
                                </span>
                                {Boolean(
                                  neg.bestNetOffer.connector_id &&
                                    (neg.bestNetOffer.raw_offer as Record<string, unknown> | undefined)
                                      ?.Search_Key &&
                                    (neg.bestNetOffer.raw_offer as Record<string, unknown> | undefined)
                                      ?.Flight_Key,
                                ) && (
                                  <div className="flex items-center gap-1">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-[11px]"
                                      onClick={() =>
                                        void handleInspectFlightDetail(
                                          neg.bestNetOffer,
                                          'fare_rule',
                                        )
                                      }
                                    >
                                      FareRule
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-[11px]"
                                      onClick={() =>
                                        void handleInspectFlightDetail(
                                          neg.bestNetOffer,
                                          'reprice',
                                        )
                                      }
                                    >
                                      Reprice
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-[11px]"
                                      onClick={() =>
                                        void handleInspectFlightDetail(
                                          neg.bestNetOffer,
                                          'ssr',
                                        )
                                      }
                                    >
                                      SSR
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-2 text-[11px]"
                                      onClick={() =>
                                        void handleInspectFlightDetail(
                                          neg.bestNetOffer,
                                          'seatmap',
                                        )
                                      }
                                    >
                                      Seats
                                    </Button>
                                  </div>
                                )}
                                {canWrite && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={idx === 0 ? 'default' : 'outline'}
                                    onClick={() =>
                                      openNewBooking(neg.bestNetOffer, neg)
                                    }
                                  >
                                    Book Deal Fare
                                  </Button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'rules' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {t('fareRulesDescription')}
            </p>
            {canWrite && (
              <Button type="button" size="sm" onClick={openCreateRule}>
                <Plus className="mr-1.5 h-4 w-4" />
                {t('newFareRuleButton')}
              </Button>
            )}
          </div>

          {rules.length === 0 ? (
            <Card className="border-dashed border-border bg-card/50 p-8 text-center text-sm text-muted-foreground">
              {t('noFareRules')}
            </Card>
          ) : (
            <div className="space-y-2.5">
              {rules.map((r) => (
                <Card
                  key={r.id}
                  className="border-border bg-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-foreground">
                        {r.name}
                      </span>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {r.route_pattern}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        P{r.priority}
                      </Badge>
                      <Badge variant="outline" className="text-[11px] capitalize">
                        {r.route_scope ?? 'all'}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">
                        {r.negotiation_mode}
                      </Badge>
                      <Badge variant="secondary" className="text-[11px]">
                        Fee: {r.platform_fee_mode ?? 'full'}
                        {r.platform_fee_mode === 'percentage'
                          ? ` (${r.platform_fee_percent ?? 100}%)`
                          : ''}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t('fareRuleFormulaSummary', {
                        qPct: r.quoted_markup_percent,
                        qFixed: r.quoted_markup_fixed,
                        nPct: r.negotiated_markup_percent,
                        nFixed: r.negotiated_markup_fixed,
                        floor: r.min_profit_floor,
                      })}
                      {` · Dom ₹${r.domestic_adult_platform_fee ?? 599}/A ₹${r.domestic_child_platform_fee ?? 599}/C ₹${r.domestic_infant_platform_fee ?? 199}/I · Intl ₹${r.international_adult_platform_fee ?? 799}`}
                      {r.airline_codes?.length
                        ? ` · Airlines: ${r.airline_codes.join(', ')}`
                        : ''}
                    </p>
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={r.is_active}
                        onCheckedChange={(v) => void handleToggleRule(r, v)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => openEditRule(r)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void handleDeleteRule(r.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                      </Button>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {t('schedulerDescription')}
            </p>
            {canWrite && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={runningScheduler}
                  onClick={() => void handleRunSchedulerNow()}
                >
                  {runningScheduler ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="mr-1.5 h-4 w-4" />
                  )}
                  {t('runRemindersNow')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={savingScheduler}
                  onClick={() => void handleSaveScheduler()}
                >
                  {savingScheduler ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 h-4 w-4" />
                  )}
                  {t('save')}
                </Button>
              </div>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card className="border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('schedQuoteTitle')}
                </h3>
                <Switch
                  checked={schedQuoteEnabled}
                  onCheckedChange={setSchedQuoteEnabled}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('schedQuoteDesc')}</p>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('schedDelayHours')}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={schedQuoteHours}
                  onChange={(e) => setSchedQuoteHours(e.target.value)}
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  checked={schedNegNudge}
                  onCheckedChange={setSchedNegNudge}
                />
                {t('schedIncludeNegNudge')}
              </label>
            </Card>

            <Card className="border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('schedPreTitle')}
                </h3>
                <Switch
                  checked={schedPreEnabled}
                  onCheckedChange={setSchedPreEnabled}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('schedPreDesc')}</p>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('schedHoursBefore')}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={schedPreHours}
                  onChange={(e) => setSchedPreHours(e.target.value)}
                />
              </div>
            </Card>

            <Card className="border-border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('schedCsatTitle')}
                </h3>
                <Switch
                  checked={schedCsatEnabled}
                  onCheckedChange={setSchedCsatEnabled}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('schedCsatDesc')}</p>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('schedHoursAfter')}
                </label>
                <Input
                  type="number"
                  min={1}
                  value={schedCsatHours}
                  onChange={(e) => setSchedCsatHours(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('schedGoogleReviewUrl')}
                </label>
                <Input
                  value={schedReviewUrl}
                  onChange={(e) => setSchedReviewUrl(e.target.value)}
                  placeholder="https://g.page/r/..."
                />
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Create Offline / Live Booking Modal */}
      <Dialog open={bookingModalOpen} onOpenChange={setBookingModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('newBookingTitle')}</DialogTitle>
            <DialogDescription>{t('newBookingDescription')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('bookingTypeLabel')}
                </label>
                <select
                  value={bType}
                  onChange={(e) =>
                    setBType(e.target.value as 'flight' | 'tour')
                  }
                  disabled={Boolean(bLiveOffer)}
                  className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
                >
                  <option value="flight">{t('typeFlight')}</option>
                  <option value="tour">{t('typeTour')}</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('contactLabel')}
                </label>
                <select
                  value={bContactId}
                  onChange={(e) => setBContactId(e.target.value)}
                  className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
                >
                  <option value="">{t('selectContactOptional')}</option>
                  {contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ? `${c.name} (${c.phone})` : c.phone}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!bContactId && (
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={bCustomerName}
                  onChange={(e) => setBCustomerName(e.target.value)}
                  placeholder={t('customerNamePlaceholder')}
                />
                <Input
                  value={bCustomerPhone}
                  onChange={(e) => setBCustomerPhone(e.target.value)}
                  placeholder={t('customerPhonePlaceholder')}
                />
              </div>
            )}

            {bType === 'flight' ? (
              <div className="grid grid-cols-2 gap-2">
                <Input
                  value={bOrigin}
                  onChange={(e) => setBOrigin(e.target.value.toUpperCase())}
                  placeholder="Origin (e.g. DEL)"
                />
                <Input
                  value={bDestination}
                  onChange={(e) =>
                    setBDestination(e.target.value.toUpperCase())
                  }
                  placeholder="Destination (e.g. DXB)"
                />
                <Input
                  type="date"
                  value={bDepartureDate}
                  onChange={(e) => setBDepartureDate(e.target.value)}
                />
                <Input
                  type="number"
                  min={1}
                  value={bPassengers}
                  onChange={(e) => setBPassengers(e.target.value)}
                  placeholder="Passengers"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <select
                  value={bTourId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBTourId(id);
                    const pkg = tours.find((p) => p.id === id);
                    if (pkg) {
                      setBDestination(pkg.destination);
                      setBAmount(String(pkg.price_amount));
                      setBCurrency(pkg.currency);
                    }
                  }}
                  className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
                >
                  <option value="">{t('selectTourPackage')}</option>
                  {tours.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.currency} {p.price_amount})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="date"
                    value={bTravelDate}
                    onChange={(e) => setBTravelDate(e.target.value)}
                  />
                  <Input
                    type="number"
                    min={1}
                    value={bPassengers}
                    onChange={(e) => setBPassengers(e.target.value)}
                    placeholder="Travelers"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('totalAmountLabel')}
                </label>
                <Input
                  type="number"
                  min={0}
                  value={bAmount}
                  onChange={(e) => setBAmount(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('currencyLabel')}
                </label>
                <Input
                  value={bCurrency}
                  onChange={(e) => setBCurrency(e.target.value.toUpperCase())}
                />
              </div>
            </div>

            <Textarea
              value={bNotes}
              onChange={(e) => setBNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              rows={2}
            />

            <div className="flex items-center justify-between">
              <span className="text-xs text-foreground">
                {t('sendPaymentLinkToggle')}
              </span>
              <Switch checked={bSendLink} onCheckedChange={setBSendLink} />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBookingModalOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={savingBooking}
              onClick={() => void handleCreateBooking()}
            >
              {savingBooking && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {t('saveBooking')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Issue Ticket / Enter PNR Modal */}
      <Dialog
        open={Boolean(ticketModalBooking)}
        onOpenChange={(open) => !open && setTicketModalBooking(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t('issueTicketTitle', {
                ref: ticketModalBooking?.booking_ref ?? '',
              })}
            </DialogTitle>
            <DialogDescription>{t('issueTicketDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              value={pnr}
              onChange={(e) => setPnr(e.target.value.toUpperCase())}
              placeholder={t('pnrPlaceholder')}
            />
            <Input
              value={ticketNumber}
              onChange={(e) => setTicketNumber(e.target.value)}
              placeholder={t('ticketNumberPlaceholder')}
            />
            <Input
              value={supplierRef}
              onChange={(e) => setSupplierRef(e.target.value)}
              placeholder={t('supplierRefPlaceholder')}
            />
            <Input
              value={voucherUrl}
              onChange={(e) => setVoucherUrl(e.target.value)}
              placeholder={t('voucherUrlPlaceholder')}
            />
            <Textarea
              value={ticketNotes}
              onChange={(e) => setTicketNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              rows={2}
            />
            <div className="flex items-center justify-between">
              <span className="text-xs text-foreground">
                {t('sendTicketWhatsAppToggle')}
              </span>
              <Switch
                checked={sendTicketWhatsApp}
                onCheckedChange={setSendTicketWhatsApp}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTicketModalBooking(null)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={busyId === ticketModalBooking?.id}
              onClick={() => void handleIssueTicket()}
            >
              {t('confirmIssueTicket')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Quote Update Modal */}
      <Dialog
        open={Boolean(quoteBooking)}
        onOpenChange={(open) => !open && setQuoteBooking(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t('quoteTitle', { ref: quoteBooking?.booking_ref ?? '' })}
            </DialogTitle>
            <DialogDescription>{t('quoteDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                min={0}
                value={quoteAmount}
                onChange={(e) => setQuoteAmount(e.target.value)}
                placeholder="Amount"
              />
              <Input
                value={quoteCurrency}
                onChange={(e) =>
                  setQuoteCurrency(e.target.value.toUpperCase())
                }
                placeholder="INR"
              />
            </div>
            <Textarea
              value={quoteNotes}
              onChange={(e) => setQuoteNotes(e.target.value)}
              placeholder={t('notesPlaceholder')}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setQuoteBooking(null)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={busyId === quoteBooking?.id}
              onClick={() => void handleSaveQuote()}
            >
              {t('saveQuote')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tour Package Modal */}
      <Dialog open={tourModalOpen} onOpenChange={setTourModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingTourId ? t('editTourTitle') : t('addTourTitle')}
            </DialogTitle>
            <DialogDescription>{t('tourModalDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              value={tTitle}
              onChange={(e) => setTTitle(e.target.value)}
              placeholder={t('tourTitlePlaceholder')}
            />
            <Input
              value={tDestination}
              onChange={(e) => setTDestination(e.target.value)}
              placeholder={t('tourDestinationPlaceholder')}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                min={1}
                value={tDays}
                onChange={(e) => setTDays(e.target.value)}
                placeholder="Days"
              />
              <Input
                type="number"
                min={0}
                value={tNights}
                onChange={(e) => setTNights(e.target.value)}
                placeholder="Nights"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                min={0}
                value={tPrice}
                onChange={(e) => setTPrice(e.target.value)}
                placeholder="Price per person"
              />
              <Input
                value={tCurrency}
                onChange={(e) => setTCurrency(e.target.value.toUpperCase())}
                placeholder="INR"
              />
            </div>
            <Input
              value={tShortDesc}
              onChange={(e) => setTShortDesc(e.target.value)}
              placeholder={t('tourShortDescPlaceholder')}
            />
            <Textarea
              value={tInclusions}
              onChange={(e) => setTInclusions(e.target.value)}
              placeholder={t('tourInclusionsPlaceholder')}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setTourModalOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={savingTour}
              onClick={() => void handleSaveTour()}
            >
              {savingTour && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual UPI / Bank Payment Proof Verification Modal */}
      <Dialog
        open={Boolean(proofBooking)}
        onOpenChange={(o) => !o && setProofBooking(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('verifyProofModalTitle')}</DialogTitle>
            <DialogDescription>
              {proofBooking
                ? `${proofBooking.booking_ref} · ${proofBooking.currency} ${Number(proofBooking.total_amount).toLocaleString()}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          {proofBooking && (
            <div className="space-y-3 py-2">
              {proofBooking.payment_screenshot_url ? (
                <div className="overflow-hidden rounded-lg border border-border bg-muted/40 p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={proofBooking.payment_screenshot_url}
                    alt="Customer payment proof"
                    className="max-h-72 w-full rounded object-contain"
                  />
                  <div className="mt-2 flex justify-end">
                    <a
                      href={proofBooking.payment_screenshot_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {t('openFullScreenshot')}
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t('noScreenshotPreview')}
                </p>
              )}

              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('utrReferenceLabel')}
                </label>
                <Input
                  value={proofRef}
                  onChange={(e) => setProofRef(e.target.value)}
                  placeholder="UTR / UPI Ref No."
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('rejectionReasonLabel')}
                </label>
                <Input
                  value={proofRejectReason}
                  onChange={(e) => setProofRejectReason(e.target.value)}
                  placeholder={t('rejectionReasonPlaceholder')}
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch
                  checked={proofSendWhatsapp}
                  onCheckedChange={setProofSendWhatsapp}
                />
                {t('notifyCustomerWhatsapp')}
              </label>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busyId === proofBooking?.id}
              onClick={() => void handleVerifyProof('reject')}
            >
              <XCircle className="mr-1.5 h-4 w-4 text-rose-400" />
              {t('rejectProofButton')}
            </Button>
            <Button
              type="button"
              disabled={busyId === proofBooking?.id}
              onClick={() => void handleVerifyProof('approve')}
            >
              <ShieldCheck className="mr-1.5 h-4 w-4" />
              {t('approveProofButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Fare Rule Modal */}
      <Dialog open={ruleModalOpen} onOpenChange={setRuleModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingRuleId ? t('editFareRuleTitle') : t('newFareRuleTitle')}
            </DialogTitle>
            <DialogDescription>{t('fareRuleModalDescription')}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('ruleNameLabel')}
                </label>
                <Input
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="DEL Domestic Standard"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('rulePriorityLabel')}
                </label>
                <Input
                  type="number"
                  value={rPriority}
                  onChange={(e) => setRPriority(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  Route Scope
                </label>
                <select
                  value={rRouteScope}
                  onChange={(e) => setRRouteScope(e.target.value as RouteScope)}
                  className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
                >
                  <option value="all">All Routes</option>
                  <option value="domestic">Domestic (India)</option>
                  <option value="international">International</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('routePatternLabel')}
                </label>
                <Input
                  value={rRoutePattern}
                  onChange={(e) => setRRoutePattern(e.target.value.toUpperCase())}
                  placeholder="DEL-* or DEL-BOM or *-*"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted-foreground">
                  {t('airlinesLabel')}
                </label>
                <Input
                  value={rAirlines}
                  onChange={(e) => setRAirlines(e.target.value.toUpperCase())}
                  placeholder="6E, AI, UK"
                />
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
              <p className="text-xs font-semibold text-foreground">
                Layer 1: Airline Regular Fare + Fixed Platform Fees
              </p>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Dom Adult Fee
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rDomAdult}
                    onChange={(e) => setRDomAdult(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Dom Child (2–11y)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rDomChild}
                    onChange={(e) => setRDomChild(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Dom Infant (&lt;2y)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rDomInfant}
                    onChange={(e) => setRDomInfant(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Intl Adult Fee
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rIntlAdult}
                    onChange={(e) => setRIntlAdult(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Intl Child (2–11y)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rIntlChild}
                    onChange={(e) => setRIntlChild(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Intl Infant (&lt;2y)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    value={rIntlInfant}
                    onChange={(e) => setRIntlInfant(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    {t('quotedMarkupPctLabel')}
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    value={rQuotedPct}
                    onChange={(e) => setRQuotedPct(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    {t('quotedMarkupFixedLabel')}
                  </label>
                  <Input
                    type="number"
                    value={rQuotedFixed}
                    onChange={(e) => setRQuotedFixed(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2.5">
              <p className="text-xs font-semibold text-foreground">
                Layer 2: Nett Fare + Flyongo Service Fee + Platform/Convenience Fee
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Flyongo Service Fee (%)
                  </label>
                  <Input
                    type="number"
                    step="0.5"
                    value={rNegPct}
                    onChange={(e) => setRNegPct(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Flyongo Service Fee (Fixed)
                  </label>
                  <Input
                    type="number"
                    value={rNegFixed}
                    onChange={(e) => setRNegFixed(e.target.value)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    {t('minProfitFloorLabel')}
                  </label>
                  <Input
                    type="number"
                    value={rMinFloor}
                    onChange={(e) => setRMinFloor(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-muted-foreground">
                  Platform / Convenience Fee Collection Option
                </label>
                <select
                  value={rPlatformFeeMode}
                  onChange={(e) =>
                    setRPlatformFeeMode(e.target.value as PlatformFeeMode)
                  }
                  className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
                >
                  <option value="full">
                    Take Full Fixed Platform Fee (100%)
                  </option>
                  <option value="percentage">
                    Take Percentage (%) of Fixed Platform Fee
                  </option>
                  <option value="custom_amount">
                    Take Custom Amount per Adult / Child / Infant
                  </option>
                  <option value="waive">
                    Waive Platform Fee (0 — Flyongo Service Fee only)
                  </option>
                </select>
              </div>

              {rPlatformFeeMode === 'percentage' && (
                <div>
                  <label className="mb-1 block text-[11px] text-muted-foreground">
                    Percentage of Fixed Platform Fee (%)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    max={200}
                    value={rPlatformFeePercent}
                    onChange={(e) => setRPlatformFeePercent(e.target.value)}
                  />
                </div>
              )}

              {rPlatformFeeMode === 'custom_amount' && (
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Custom Adult Fee
                    </label>
                    <Input
                      type="number"
                      min={0}
                      value={rCustomAdult}
                      onChange={(e) => setRCustomAdult(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Custom Child Fee
                    </label>
                    <Input
                      type="number"
                      min={0}
                      value={rCustomChild}
                      onChange={(e) => setRCustomChild(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-muted-foreground">
                      Custom Infant Fee
                    </label>
                    <Input
                      type="number"
                      min={0}
                      value={rCustomInfant}
                      onChange={(e) => setRCustomInfant(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                {t('negotiationModeLabel')}
              </label>
              <select
                value={rMode}
                onChange={(e) => setRMode(e.target.value as NegotiationMode)}
                className="w-full rounded-md border border-border bg-muted px-2 py-2 text-sm"
              >
                <option value="lowest_net_across_apis">
                  {t('negModeLowestAll')}
                </option>
                <option value="travelogy_net_only">
                  {t('negModeTravelogyOnly')}
                </option>
                <option value="discount_from_quote">
                  {t('negModeDiscountQuote')}
                </option>
              </select>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRuleModalOpen(false)}
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={savingRule}
              onClick={() => void handleSaveRule()}
            >
              {savingRule && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Live Travelogy Stage Inspector Modal */}
      <Dialog
        open={flightDetailModal.open}
        onOpenChange={(open) =>
          setFlightDetailModal((prev) => ({ ...prev, open }))
        }
      >
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{flightDetailModal.title}</DialogTitle>
            <DialogDescription>
              Live supplier response from Travelogy Client 2.0 Air API
            </DialogDescription>
          </DialogHeader>
          {flightDetailModal.loading ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Fetching live supplier data...
            </div>
          ) : flightDetailModal.error ? (
            <p className="rounded-md border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">
              {flightDetailModal.error}
            </p>
          ) : (
            <pre className="max-h-96 overflow-auto rounded-md border border-border bg-muted/40 p-3 text-[11px] leading-relaxed">
              {JSON.stringify(flightDetailModal.data, null, 2)}
            </pre>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setFlightDetailModal((prev) => ({ ...prev, open: false }))
              }
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
