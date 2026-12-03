"use client";

import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { canSendMessages } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import type { Contact, CustomField, Deal, ContactNote, Tag } from "@/types";
import type { TravelBooking } from "@/lib/travel/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  Tag as TagIcon,
  DollarSign,
  StickyNote,
  Plus,
  X,
  Megaphone,
  ShieldBan,
  Plane,
  SlidersHorizontal,
  ExternalLink,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import { maskPhoneNumber } from "@/lib/settings/workspace-settings";
import { addContactTag, deleteContactTag } from "@/lib/contacts/tag-api";

interface ContactSidebarProps {
  contact: Contact | null;
  conversationId?: string | null;
}

export function ContactSidebar({ contact, conversationId = null }: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const dateLocale = getDateLocale(useLocale());
  const tThread = useTranslations("Inbox.messageThread");

  const { accountId, accountRole, maskPhones } = useAuth();
  const canManageContactTags = accountRole ? canSendMessages(accountRole) : false;
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [savingFieldId, setSavingFieldId] = useState<string | null>(null);
  const [bookings, setBookings] = useState<TravelBooking[]>([]);
  const [optedOut, setOptedOut] = useState<boolean>(Boolean(contact?.opted_out));
  const [savingOptOut, setSavingOptOut] = useState(false);

  // Interakt Ultra: AI Thread Summary + Sentiment + Whisper Notes + Snooze + Flags
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiSentiment, setAiSentiment] = useState<string | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(false);
  const [whisperNotes, setWhisperNotes] = useState<Array<{ id: string; author_name: string | null; note: string; created_at: string }>>([]);
  const [whisperDraft, setWhisperDraft] = useState("");
  const [savingWhisper, setSavingWhisper] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState<string | null>(null);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);

  useEffect(() => {
    setAiSummary(null);
    setAiSentiment(null);
    setSnoozedUntil(null);
    setIsFavorite(false);
    setIsBlocked(false);
    if (!conversationId) {
      setWhisperNotes([]);
      return;
    }
    const supabase = createClient();
    supabase
      .from("conversations")
      .select("is_favorite, is_blocked, snoozed_until, ai_summary, ai_sentiment")
      .eq("id", conversationId)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) return;
        setIsFavorite(Boolean(data.is_favorite));
        setIsBlocked(Boolean(data.is_blocked));
        setSnoozedUntil(data.snoozed_until ?? null);
        if (data.ai_summary) setAiSummary(data.ai_summary);
        if (data.ai_sentiment) setAiSentiment(data.ai_sentiment);
      });

    fetch(`/api/inbox/notes?conversation_id=${encodeURIComponent(conversationId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (r.ok) setWhisperNotes(d.notes ?? []);
      })
      .catch(() => {});
  }, [conversationId]);

  useEffect(() => {
    setOptedOut(Boolean(contact?.opted_out));
  }, [contact?.id, contact?.opted_out]);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, tags, custom fields/values, and travel bookings in parallel
    const [dealsRes, notesRes, tagsRes, allTagsRes, fieldsRes, valuesRes, bookingsRes] =
      await Promise.all([
        supabase
          .from("deals")
          .select("*, stage:pipeline_stages(*)")
          .eq("contact_id", contact.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("contact_notes")
          .select("*")
          .eq("contact_id", contact.id)
          .order("created_at", { ascending: false }),
        supabase
          .from("contact_tags")
          .select("id, tag_id, tags(*)")
          .eq("contact_id", contact.id),
        supabase.from("tags").select("*").order("name"),
        supabase.from("custom_fields").select("*").order("field_name"),
        supabase
          .from("contact_custom_values")
          .select("custom_field_id, value")
          .eq("contact_id", contact.id),
        supabase
          .from("travel_bookings")
          .select("id, booking_ref, booking_type, status, payment_status, origin, destination, total_amount, currency, pnr")
          .eq("contact_id", contact.id)
          .order("created_at", { ascending: false })
          .limit(5),
      ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (allTagsRes.data) setAllTags(allTagsRes.data as Tag[]);
    if (fieldsRes.data) setCustomFields(fieldsRes.data as CustomField[]);
    if (valuesRes.data) {
      const valMap: Record<string, string> = {};
      for (const row of valuesRes.data as Array<{ custom_field_id: string; value: string | null }>) {
        if (row.value != null) valMap[row.custom_field_id] = row.value;
      }
      setCustomValues(valMap);
    }
    if (bookingsRes.data) setBookings(bookingsRes.data as TravelBooking[]);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  const handleToggleTag = useCallback(async (tagId: string) => {
    if (!contact || savingTags) return;
    const assignedTag = tags.find((tag) => tag.id === tagId);
    setSavingTags(true);
    try {
      if (assignedTag) await deleteContactTag(contact.id, tagId);
      else await addContactTag(contact.id, tagId);
      await fetchContactData();
    } catch (error) {
      console.error("Failed to update contact tags from inbox:", error);
      toast.error(
        error instanceof Error ? error.message : tSidebar("tagUpdateFailed"),
      );
    } finally {
      setSavingTags(false);
    }
  }, [contact, fetchContactData, savingTags, tags, tSidebar]);

  const handleCopyPhone = useCallback(async () => {
    if (maskPhones) {
      toast.info("Phone number masked by workspace privacy policy");
      return;
    }
    const handle = contact ? contactHandle(contact) : '';
    if (!handle) return;
    await navigator.clipboard.writeText(handle);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [contact, maskPhones]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
    }
    setAddingNote(false);
  }, [contact, newNote, accountId]);

  const handleToggleOptOut = useCallback(async (nextOptOut: boolean) => {
    if (!contact || savingOptOut) return;
    setSavingOptOut(true);
    try {
      const { error } = await createClient()
        .from("contacts")
        .update({
          opted_out: nextOptOut,
          opted_out_at: nextOptOut ? new Date().toISOString() : null,
          marketing_opt_in: !nextOptOut,
        })
        .eq("id", contact.id);
      if (error) throw error;
      setOptedOut(nextOptOut);
      toast.success(
        nextOptOut ? tSidebar("optedOutEnabled") : tSidebar("optedOutDisabled"),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update opt-out");
    } finally {
      setSavingOptOut(false);
    }
  }, [contact, savingOptOut, tSidebar]);

  const handleSaveCustomField = useCallback(async (fieldId: string) => {
    if (!contact || !accountId) return;
    setSavingFieldId(fieldId);
    try {
      const value = customValues[fieldId] ?? "";
      const { error } = await createClient()
        .from("contact_custom_values")
        .upsert(
          {
            contact_id: contact.id,
            custom_field_id: fieldId,
            account_id: accountId,
            value,
          },
          { onConflict: "contact_id,custom_field_id" },
        );
      if (error) throw error;
      toast.success(tSidebar("customFieldSaved"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save field");
    } finally {
      setSavingFieldId(null);
    }
  }, [contact, accountId, customValues, tSidebar]);

  if (!contact) {
    return (
      <div className="flex h-full w-full items-center justify-center border-l border-border bg-card lg:w-70">
        <p className="text-sm text-muted-foreground">{tThread("selectConversation")}</p>
      </div>
    );
  }

  const safeHandle = maskPhones
    ? contact.phone
      ? maskPhoneNumber(contact.phone, true)
      : contactHandle(contact)
    : contactHandle(contact);
  const displayName = contact.name || safeHandle;
  const initials = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex h-full w-full flex-col border-l border-border bg-card lg:w-70">
      <ScrollArea className="flex-1">
        <div className="p-4">
          {/* Contact Info */}
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted text-lg font-semibold text-foreground">
              {contact.avatar_url ? (
                <img
                  src={contact.avatar_url}
                  alt={displayName}
                  className="h-16 w-16 rounded-full object-cover"
                />
              ) : (
                initials
              )}
            </div>
            <h3 className="mt-3 text-sm font-semibold text-foreground">
              {displayName}
            </h3>
            {contact.company && (
              <p className="text-xs text-muted-foreground">{contact.company}</p>
            )}
          </div>

          {/* Phone */}
          <div className="mt-4 space-y-2">
            <button
              onClick={handleCopyPhone}
              style={{ cursor: "pointer" }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted"
            >
              <Phone className="h-4 w-4 text-muted-foreground" />
              <span className="flex-1 text-left">
                {safeHandle}
              </span>
              {copied ? (
                <Check className="h-3 w-3 text-primary" />
              ) : (
                <Copy className="h-3 w-3 text-muted-foreground" />
              )}
            </button>

            {contact.email && (
              <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <span className="truncate">{contact.email}</span>
              </div>
            )}

            {/* Marketing Opt-out compliance */}
            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-xs">
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <ShieldBan className="h-3.5 w-3.5 text-rose-400" />
                {tSidebar("marketingOptOutLabel")}
              </span>
              <Switch
                checked={optedOut}
                disabled={!canManageContactTags || savingOptOut}
                onCheckedChange={(v) => void handleToggleOptOut(v)}
              />
            </div>

            {/* CTWA Ad attribution */}
            {(contact.ctwa_clid || contact.ctwa_headline || contact.ctwa_source_id) && (
              <div className="rounded-lg border border-fuchsia-500/30 bg-fuchsia-500/10 px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-medium text-fuchsia-300">
                  <Megaphone className="h-3.5 w-3.5" />
                  <span>{tSidebar("ctwaAdSource")}</span>
                </div>
                {contact.ctwa_headline && (
                  <p className="mt-1 text-foreground">{contact.ctwa_headline}</p>
                )}
                {contact.ctwa_source_id && (
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                    Ad ID: {contact.ctwa_source_id}
                  </p>
                )}
              </div>
            )}

            {/* AI Sales Qualification & Lead Score */}
            {((contact.lead_score ?? 0) > 0 ||
              (contact.lead_stage && contact.lead_stage !== "new") ||
              Object.keys(contact.qualification_data ?? {}).length > 0) && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2 font-medium text-primary">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5" />
                    {tSidebar("aiLeadTitle")}
                  </span>
                  <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                    {contact.lead_stage ?? "qualifying"} · {contact.lead_score ?? 0}
                  </span>
                </div>
                {Object.keys(contact.qualification_data ?? {}).length > 0 && (
                  <div className="mt-1.5 space-y-1 border-t border-primary/15 pt-1.5">
                    {Object.entries(contact.qualification_data ?? {}).map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="capitalize text-muted-foreground">
                          {k.replace(/_/g, " ")}
                        </span>
                        <span className="truncate font-medium text-foreground">
                          {String(v)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Tags */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <TagIcon className="h-3 w-3" />
                {tSidebar("tags")}
              </div>
              {canManageContactTags && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    disabled={savingTags}
                    style={{ cursor: savingTags ? "not-allowed" : "pointer" }}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3" />
                    {tSidebar("addTags")}
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 border-border bg-popover">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel className="text-xs text-muted-foreground">
                        {tSidebar("availableTags")}
                      </DropdownMenuLabel>
                      {allTags.length === 0 ? (
                        <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                          {tSidebar("noAvailableTags")}
                        </DropdownMenuItem>
                      ) : (
                        allTags.map((tag) => (
                          <DropdownMenuCheckboxItem
                            key={tag.id}
                            checked={tags.some((assigned) => assigned.id === tag.id)}
                            onCheckedChange={() => void handleToggleTag(tag.id)}
                            disabled={savingTags}
                            style={{ cursor: savingTags ? "default" : "pointer" }}
                            className="text-sm text-popover-foreground"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: tag.color }}
                            />
                            <span className="truncate">{tag.name}</span>
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noTags")}</p>
              ) : (
                tags.map((tag) => (
                  <span
                    key={tag.contact_tag_id}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                    style={{
                      backgroundColor: `${tag.color}20`,
                      color: tag.color,
                    }}
                  >
                    <span>{tag.name}</span>
                    {canManageContactTags && (
                      <button
                        type="button"
                        aria-label={tSidebar("removeTag", { tag: tag.name })}
                        title={tSidebar("removeTag", { tag: tag.name })}
                        onClick={() => void handleToggleTag(tag.id)}
                        disabled={savingTags}
                        style={{ cursor: savingTags ? "default" : "pointer" }}
                        className="rounded-full opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Travel Bookings */}
          <div>
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                <Plane className="h-3 w-3" />
                {tSidebar("travelBookings")}
              </div>
              <Link
                href="/travel"
                className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
              >
                {tSidebar("openTravelDesk")}
                <ExternalLink className="h-2.5 w-2.5" />
              </Link>
            </div>
            <div className="mt-2 space-y-2">
              {bookings.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noTravelBookings")}</p>
              ) : (
                bookings.map((bk) => (
                  <div key={bk.id} className="rounded-lg bg-muted px-3 py-2 text-xs">
                    <div className="flex items-center justify-between font-medium text-foreground">
                      <span className="font-mono">{bk.booking_ref}</span>
                      <span>
                        {bk.currency} {Number(bk.total_amount).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {bk.origin && bk.destination
                        ? `${bk.origin} → ${bk.destination}`
                        : bk.destination || bk.booking_type}{' '}
                      · {bk.status} ({bk.payment_status})
                    </p>
                    {bk.pnr && (
                      <p className="mt-0.5 font-mono text-[10px] text-emerald-400">
                        PNR: {bk.pnr}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {customFields.length > 0 && (
            <>
              <div className="my-4 border-t border-border" />
              <div>
                <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                  <SlidersHorizontal className="h-3 w-3" />
                  {tSidebar("customFields")}
                </div>
                <div className="mt-2 space-y-2">
                  {customFields.map((field) => (
                    <div key={field.id} className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">
                        {field.field_name}
                      </label>
                      <div className="flex gap-1">
                        <Input
                          value={customValues[field.id] ?? ""}
                          onChange={(e) =>
                            setCustomValues((prev) => ({
                              ...prev,
                              [field.id]: e.target.value,
                            }))
                          }
                          disabled={!canManageContactTags}
                          className="h-7 bg-muted text-xs"
                        />
                        {canManageContactTags && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-[11px]"
                            disabled={savingFieldId === field.id}
                            onClick={() => void handleSaveCustomField(field.id)}
                          >
                            <Check className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Active Deals */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <DollarSign className="h-3 w-3" />
              {tSidebar("deals")}
            </div>
            <div className="mt-2 space-y-2">
              {deals.length === 0 ? (
                <p className="px-1 text-xs text-muted-foreground">{tSidebar("noDeals")}</p>
              ) : (
                deals.map((deal) => (
                  <div
                    key={deal.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="text-sm font-medium text-foreground">
                      {deal.title}
                    </p>
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {deal.currency ?? "$"}
                        {deal.value.toLocaleString()}
                      </span>
                      {deal.stage && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: `${deal.stage.color}20`,
                            color: deal.stage.color,
                          }}
                        >
                          {deal.stage.name}
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Divider */}
          <div className="my-4 border-t border-border" />

          {/* Notes */}
          <div>
            <div className="flex items-center gap-2 px-1 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <StickyNote className="h-3 w-3" />
              {tSidebar("notes")}
            </div>
            <div className="mt-2">
              <div className="flex gap-2">
                <textarea
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder={tSidebar("addNotePlaceholder")}
                  rows={2}
                  className="flex-1 resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
                />
                <Button
                  size="sm"
                  className="h-auto bg-primary px-2 hover:bg-primary/90"
                  onClick={handleAddNote}
                  disabled={!newNote.trim() || addingNote}
                >
                  <Plus className="h-3 w-3" />
                </Button>
              </div>

              <div className="mt-2 space-y-2">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-lg bg-muted px-3 py-2"
                  >
                    <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                      {note.note_text}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      {format(new Date(note.created_at), "PP HH:mm", { locale: dateLocale })}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {conversationId && (
            <>
              <div className="my-4 border-t border-border" />
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1">
                  <span className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wider text-muted-foreground">
                    <Sparkles className="h-3 w-3 text-primary" />
                    AI Summary &amp; Snooze
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[10px]"
                    disabled={loadingSummary}
                    onClick={async () => {
                      setLoadingSummary(true);
                      try {
                        const r = await fetch("/api/inbox/ai-summary", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ conversation_id: conversationId }),
                        });
                        const d = await r.json().catch(() => ({}));
                        if (!r.ok) {
                          toast.error(d.error || "Could not summarize conversation");
                          return;
                        }
                        if (d.ai_summary) {
                          setAiSummary(d.ai_summary);
                          setAiSentiment(d.ai_sentiment || null);
                        }
                      } finally {
                        setLoadingSummary(false);
                      }
                    }}
                  >
                    {loadingSummary ? "Summarizing…" : "Summarize"}
                  </Button>
                </div>

                {aiSummary && (
                  <div className="rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-xs">
                    {aiSentiment && (
                      <span className="mb-1 inline-block rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                        Sentiment: {aiSentiment}
                      </span>
                    )}
                    <p className="text-foreground">{aiSummary}</p>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={isFavorite ? "default" : "outline"}
                    className="h-7 px-2 text-[11px]"
                    onClick={async () => {
                      const next = !isFavorite;
                      const res = await fetch("/api/inbox/flags", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ conversation_id: conversationId, is_favorite: next }),
                      });
                      if (!res.ok) {
                        toast.error("Could not update favorite status");
                        return;
                      }
                      setIsFavorite(next);
                      toast.success(next ? "Starred conversation" : "Removed star");
                    }}
                  >
                    {isFavorite ? "★ Starred" : "☆ Star"}
                  </Button>
                  <Button
                    size="sm"
                    variant={isBlocked ? "destructive" : "outline"}
                    className={cn("h-7 px-2 text-[11px]", !isBlocked && "text-destructive")}
                    onClick={async () => {
                      const next = !isBlocked;
                      const res = await fetch("/api/inbox/flags", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ conversation_id: conversationId, is_blocked: next }),
                      });
                      if (!res.ok) {
                        toast.error("Could not update block status");
                        return;
                      }
                      setIsBlocked(next);
                      toast.success(next ? "Chat marked blocked" : "Chat unblocked");
                    }}
                  >
                    {isBlocked ? "🚫 Blocked" : "🚫 Block"}
                  </Button>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Snooze conversation"
                    className="h-7 flex-1 rounded border border-border bg-muted px-2 text-[11px]"
                    value=""
                    onChange={async (e) => {
                      const hrs = Number(e.target.value);
                      if (!hrs) return;
                      const until = hrs < 0 ? null : new Date(Date.now() + hrs * 3600_000).toISOString();
                      const res = await fetch("/api/inbox/snooze", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ conversation_id: conversationId, snoozed_until: until }),
                      });
                      if (!res.ok) {
                        toast.error("Could not update snooze");
                        return;
                      }
                      setSnoozedUntil(until);
                      toast.success(until ? `Snoozed for ${hrs}h` : "Snooze cleared");
                    }}
                  >
                    <option value="">{snoozedUntil ? `Snoozed until ${new Date(snoozedUntil).toLocaleTimeString()}` : "Snooze chat…"}</option>
                    <option value="1">Snooze 1 hour</option>
                    <option value="4">Snooze 4 hours</option>
                    <option value="24">Snooze 24 hours</option>
                    <option value="-1">Clear snooze</option>
                  </select>
                </div>

                <div className="space-y-1.5 pt-1">
                  <p className="px-1 text-[11px] font-medium text-amber-400">Internal Team Whispers</p>
                  <div className="flex gap-1.5">
                    <Input
                      className="h-7 bg-amber-500/5 border-amber-500/30 text-xs"
                      placeholder="Whisper to teammates (hidden from customer)…"
                      value={whisperDraft}
                      onChange={(e) => setWhisperDraft(e.target.value)}
                      onKeyDown={async (e) => {
                        if (e.key !== "Enter" || !whisperDraft.trim() || savingWhisper) return;
                        e.preventDefault();
                        setSavingWhisper(true);
                        try {
                          const res = await fetch("/api/inbox/notes", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ conversation_id: conversationId, note: whisperDraft }),
                          });
                          const d = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            toast.error(d.error || "Could not add whisper note");
                            return;
                          }
                          if (d.note) {
                            setWhisperNotes((prev) => [d.note, ...prev]);
                            setWhisperDraft("");
                          }
                        } finally {
                          setSavingWhisper(false);
                        }
                      }}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2 text-xs"
                      disabled={!whisperDraft.trim() || savingWhisper}
                      onClick={async () => {
                        if (savingWhisper) return;
                        setSavingWhisper(true);
                        try {
                          const res = await fetch("/api/inbox/notes", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ conversation_id: conversationId, note: whisperDraft }),
                          });
                          const d = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            toast.error(d.error || "Could not add whisper note");
                            return;
                          }
                          if (d.note) {
                            setWhisperNotes((prev) => [d.note, ...prev]);
                            setWhisperDraft("");
                          }
                        } finally {
                          setSavingWhisper(false);
                        }
                      }}
                    >
                      {savingWhisper ? "…" : "Add"}
                    </Button>
                  </div>
                  {whisperNotes.map((w) => (
                    <div key={w.id} className="rounded border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                      <span className="font-semibold text-amber-300">{w.author_name || "Agent"}: </span>
                      <span className="text-foreground">{w.note}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
