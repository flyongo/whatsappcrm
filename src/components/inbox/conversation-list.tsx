"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  CONVERSATION_SELECT,
  matchesContactFilters,
  normalizeConversations,
} from "@/lib/inbox/conversations";
import { applyInboxFilter, type InboxFilter } from "@/lib/inbox/inbox-filters";
import { cn } from "@/lib/utils";
import type { Conversation, ConversationStatus, Tag } from "@/types";
import { Search, ChevronDown, X, User, ArrowUp, ArrowDown } from "lucide-react";
import { format, isToday, isYesterday, type Locale } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { useAuth } from "@/hooks/use-auth";
import { maskPhoneNumber } from "@/lib/settings/workspace-settings";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";

interface ConversationListProps {
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
  initialFilter?: InboxFilter;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: "bg-primary",
  pending: "bg-amber-500",
  closed: "bg-muted-foreground",
};


export function ConversationList({
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
  initialFilter = "all",
}: ConversationListProps) {
  const t = useTranslations("Inbox.conversationList");
  
  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(() => [
    { label: t("filterAll"), value: "all" },
    { label: t("filterUnread"), value: "unread" },
    { label: t("filterWaiting"), value: "waiting" },
    { label: t("filterUnassigned"), value: "unassigned" },
    { label: t("filterExpiring"), value: "expiring" },
    { label: t("filterOpen"), value: "open" },
    { label: t("filterPending"), value: "pending" },
    { label: t("filterClosed"), value: "closed" },
  ], [t]);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InboxFilter>(initialFilter);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [loading, setLoading] = useState(true);
  // Contact-based filters (issue #272). Tags use OR logic (a conversation
  // matches if its contact carries any selected tag), consistent with
  // Broadcast audience filtering. Company is an exact match on the field.
  const [tags, setTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [selectedCompany, setSelectedCompany] = useState<string | null>(null);
  const [channelFilter, setChannelFilter] = useState<"all" | "whatsapp" | "instagram" | "messenger" | "webchat" | "whatsapp_call" | "rcs" | "sms">("all");
  const [replyFilter, setReplyFilter] = useState<"all" | "unreplied" | "manual" | "bot" | "favorites">("all");
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedConvIds, setSelectedConvIds] = useState<string[]>([]);
  const [bulkUpdating, setBulkUpdating] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (e.key === "/" && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape" && document.activeElement === searchInputRef.current) {
        setSearch("");
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const listScrollRef = useRef<HTMLDivElement>(null);

  const handleBulkStatus = async (status: "open" | "closed") => {
    if (selectedConvIds.length === 0) return;
    setBulkUpdating(true);
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("conversations")
        .update({ status })
        .in("id", selectedConvIds);
      if (error) throw error;
      setSelectedConvIds([]);
      setBulkMode(false);
    } finally {
      setBulkUpdating(false);
    }
  };

  // Keep the latest callback in a ref so the fetch effect below can
  // have a stable, empty-dep identity. Previously the fetch useCallback
  // depended on `onConversationsLoaded`, which depends on the parent's
  // `deepLinkConvId` — so every URL change (including one the parent
  // triggered via router.replace after a click) caused a fresh
  // conversations fetch. That extra refetch was the trigger for the
  // deep-link auto-select running a second time and wiping the active
  // thread's messages.
  // Mutation lives in an effect (not render) per React 19's refs rule;
  // the fetch runs once on mount so it's fine to read the slightly
  // older value — the very next render updates the ref for any
  // subsequent async completion.
  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const { data, error } = await supabase
        .from("conversations")
        .select(CONVERSATION_SELECT)
        .order("last_message_at", { ascending: false });

      if (cancelled) return;

      if (error) {
        // Supabase errors have non-enumerable properties — log fields explicitly
        console.error("Failed to fetch conversations:", {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        setLoading(false);
        return;
      }

      onConversationsLoadedRef.current(normalizeConversations(data ?? []));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
    // `resyncToken` is included so the parent can force a refetch when
    // the realtime channel reconnects or the tab regains focus — catches
    // up on any events sent while the WS was disconnected or throttled.
  }, [resyncToken]);

  // Tag definitions for the filter picker — loaded once so labels/colours
  // stay stable regardless of which conversations happen to be loaded.
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from("tags").select("*").order("name");
      if (!cancelled && data) setTags(data as Tag[]);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Company options are derived from the loaded conversations — there's no
  // separate companies table, and only companies with a live conversation
  // are worth offering as an inbox filter.
  const companies = useMemo(() => {
    const set = new Set<string>();
    for (const c of conversations) {
      const co = c.contact?.company?.trim();
      if (co) set.add(co);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [conversations]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const t of tags) m.set(t.id, t);
    return m;
  }, [tags]);

  const filtered = useMemo(() => {
    let result = applyInboxFilter(conversations, filter, now);

    // Contact-based filters (tags via OR logic, exact company match).
    if (selectedTagIds.length > 0 || selectedCompany !== null) {
      result = result.filter((c) =>
        matchesContactFilters(c, {
          tagIds: selectedTagIds,
          company: selectedCompany,
        })
      );
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((c) => {
        const name = c.contact?.name?.toLowerCase() ?? "";
        const phone = c.contact?.phone?.toLowerCase() ?? "";
        const lastMsg = c.last_message_text?.toLowerCase() ?? "";
        return name.includes(q) || phone.includes(q) || lastMsg.includes(q);
      });
    }

    if (channelFilter !== "all") {
      result = result.filter((c) => ((c as Conversation & { channel?: string }).channel || "whatsapp") === channelFilter);
    }

    if (replyFilter !== "all") {
      result = result.filter((c) => {
        if (replyFilter === "favorites") return Boolean((c as Conversation & { is_favorite?: boolean }).is_favorite);
        const lastBy = (c as Conversation & { last_replied_by?: string }).last_replied_by || "none";
        if (replyFilter === "unreplied") return lastBy === "customer" || lastBy === "none";
        if (replyFilter === "manual") return lastBy === "agent";
        return lastBy === "bot" || lastBy === "ai";
      });
    }

    return result;
  }, [conversations, filter, now, search, selectedTagIds, selectedCompany, channelFilter, replyFilter]);

  const toggleTag = useCallback((id: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  }, []);

  const clearContactFilters = useCallback(() => {
    setSelectedTagIds([]);
    setSelectedCompany(null);
  }, []);

  const hasContactFilters = selectedTagIds.length > 0 || selectedCompany !== null;

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearch(e.target.value);
    },
    []
  );

  const handleSelect = useCallback(
    (conv: Conversation) => {
      onSelect(conv);
    },
    [onSelect]
  );

  const activeFilter = FILTER_OPTIONS.find((o) => o.value === filter);

  return (
    // w-full on mobile so the list occupies the whole viewport when it's
    // the single pane showing; fixed 320px on desktop where it shares the
    // row with the thread + contact sidebar.
    <div className="flex h-full w-full min-w-0 flex-col overflow-hidden border-r border-border bg-card md:w-72 lg:w-80">
      {/* Search + Filter */}
      <div className="min-w-0 space-y-2 border-b border-border p-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={search}
              onChange={handleSearchChange}
              placeholder={t("searchPlaceholder")}
              className="h-10 rounded-full border-border/70 bg-muted/80 pl-9 pr-8 text-base text-foreground placeholder-muted-foreground focus:border-primary/50 md:h-9 md:text-sm"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <Button
            type="button"
            variant={bulkMode ? "default" : "outline"}
            size="sm"
            className="h-9 px-2.5 text-xs shrink-0"
            onClick={() => {
              setBulkMode((v) => !v);
              setSelectedConvIds([]);
            }}
            title="Bulk select conversations"
          >
            Select
          </Button>
        </div>

        {bulkMode && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-[11px]">
            <span className="font-medium text-foreground">
              {selectedConvIds.length} selected
            </span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[11px]"
                disabled={bulkUpdating || selectedConvIds.length === 0}
                onClick={() => void handleBulkStatus("open")}
              >
                Reopen
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-6 px-2 text-[11px]"
                disabled={bulkUpdating || selectedConvIds.length === 0}
                onClick={() => void handleBulkStatus("closed")}
              >
                Close
              </Button>
            </div>
          </div>
        )}

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {[
            { id: "all", label: "All" },
            { id: "unreplied", label: "Unreplied" },
            { id: "bot", label: "AI" },
            { id: "manual", label: "Agent" },
            { id: "favorites", label: "Favorites" },
          ].map((pill) => {
            const active = replyFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setReplyFilter(pill.id as typeof replyFilter)}
                className={cn(
                  "h-7 shrink-0 rounded-full px-3 text-xs font-medium transition-all duration-150 active:scale-95",
                  active
                    ? "bg-[#00a884]/15 text-[#008f72] ring-1 ring-[#00a884]/35 dark:text-emerald-300"
                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {pill.label}
              </button>
            );
          })}
          <select
            aria-label="Channel filter"
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value as typeof channelFilter)}
            className="h-7 shrink-0 rounded-full border border-border/70 bg-muted/70 px-2.5 text-xs text-foreground"
          >
            <option value="all">All Channels</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="instagram">Instagram</option>
            <option value="messenger">Messenger</option>
            <option value="webchat">WebChat</option>
            <option value="whatsapp_call">WA Call</option>
            <option value="rcs">RCS</option>
            <option value="sms">SMS</option>
          </select>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center justify-center h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground rounded-md hover:bg-muted">
                {activeFilter?.label ?? t("filterAll")}
                <ChevronDown className="h-3 w-3" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="border-border bg-popover"
            >
              {FILTER_OPTIONS.map((opt) => (
                <DropdownMenuItem
                  key={opt.value}
                  onClick={() => setFilter(opt.value)}
                  className={cn(
                    "text-sm",
                    filter === opt.value
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {opt.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {tags.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedTagIds.length > 0
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t("tags")}
                {selectedTagIds.length > 0 && (
                  <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                    {selectedTagIds.length}
                  </span>
                )}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                {tags.map((t) => (
                  <DropdownMenuCheckboxItem
                    key={t.id}
                    checked={selectedTagIds.includes(t.id)}
                    onCheckedChange={() => toggleTag(t.id)}
                    className="text-sm text-popover-foreground"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {companies.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  "inline-flex max-w-40 items-center justify-center h-7 gap-1 px-2 text-xs rounded-md hover:bg-muted",
                  selectedCompany
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span className="truncate">{selectedCompany ?? t("company")}</span>
                <ChevronDown className="h-3 w-3 shrink-0" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="max-h-64 w-56 border-border bg-popover"
              >
                <DropdownMenuItem
                  onClick={() => setSelectedCompany(null)}
                  className={cn(
                    "text-sm",
                    selectedCompany === null
                      ? "text-primary"
                      : "text-popover-foreground"
                  )}
                >
                  {t("allCompanies")}
                </DropdownMenuItem>
                {companies.map((co) => (
                  <DropdownMenuItem
                    key={co}
                    onClick={() => setSelectedCompany(co)}
                    className={cn(
                      "text-sm",
                      selectedCompany === co
                        ? "text-primary"
                        : "text-popover-foreground"
                    )}
                  >
                    <span className="truncate">{co}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        {hasContactFilters && (
          <div className="flex flex-wrap items-center gap-1">
            {selectedTagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  onClick={() => toggleTag(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag?.color ?? "var(--muted-foreground)" }}
                  />
                  <span className="max-w-24 truncate">{tag?.name ?? t("tags")}</span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {selectedCompany && (
              <button
                onClick={() => setSelectedCompany(null)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-foreground hover:bg-muted/70"
              >
                <span className="max-w-24 truncate">{selectedCompany}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              onClick={clearContactFilters}
              className="px-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          </div>
        )}
      </div>

      {/* Conversation Items.
          `min-h-0` is load-bearing: a flex child defaults to
          min-height:auto, so without it this ScrollArea grows to fit
          every conversation instead of shrinking to the remaining
          space — the list then overflows and gets clipped by the
          parent's overflow-hidden with no scrollbar (issue #229). */}
      <div ref={listScrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <p className="text-sm text-muted-foreground">{t("noConversations")}</p>
          </div>
        ) : (
          <div className="flex flex-col">
            {filtered.map((conv) => (
              <div key={conv.id} className="flex items-center">
                {bulkMode && (
                  <input
                    type="checkbox"
                    checked={selectedConvIds.includes(conv.id)}
                    onChange={(e) =>
                      setSelectedConvIds((prev) =>
                        e.target.checked
                          ? [...prev, conv.id]
                          : prev.filter((id) => id !== conv.id),
                      )
                    }
                    aria-label={`Select ${conv.contact?.name || conv.id}`}
                    className="ml-2.5 h-5 w-5 shrink-0 rounded border-border md:h-3.5 md:w-3.5"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <ConversationItem
                    conversation={conv}
                    isActive={conv.id === activeConversationId}
                    onSelect={handleSelect}
                    t={t}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {filtered.length > 8 && (
        <div className="flex shrink-0 items-center justify-between border-t border-border/70 bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground">
          <span>{filtered.length} chats</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => listScrollRef.current?.scrollBy({ top: -400, behavior: "smooth" })}
              title="Page Up"
              className="inline-flex h-6 items-center gap-1 rounded-md border border-border/70 bg-muted/50 px-2 hover:bg-muted hover:text-foreground"
            >
              <ArrowUp className="h-3 w-3" />
              Up
            </button>
            <button
              type="button"
              onClick={() => listScrollRef.current?.scrollBy({ top: 400, behavior: "smooth" })}
              title="Page Down"
              className="inline-flex h-6 items-center gap-1 rounded-md border border-border/70 bg-muted/50 px-2 hover:bg-muted hover:text-foreground"
            >
              <ArrowDown className="h-3 w-3" />
              Down
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  t: ReturnType<typeof useTranslations>;
}

/**
 * Converts raw stored message text into a clean conversation-list preview.
 * Collapses verbose "[Unsupported message type: …]" strings into a short
 * human-readable label so the sidebar never shows internal error text.
 */
function previewText(raw: string | null | undefined, fallback: string): string {
  if (!raw) return fallback;
  if (raw.startsWith("[Unsupported message type:")) return "Media or synced item";
  if (raw.startsWith("[Meta Policy")) return "Message unavailable";
  return raw;
}

function formatMobilePhone(raw: string): string {
  const digits = raw.replace(/\D+/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return raw.startsWith("+") ? raw : `+${raw}`;
}

function formatCompactTimestamp(iso: string | null | undefined, dateLocale: Locale): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (isToday(d)) return format(d, "HH:mm");
  if (isYesterday(d)) return "Yesterday";
  return format(d, "dd/MM/yy", { locale: dateLocale });
}

const AVATAR_TONES = [
  "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  "bg-rose-500/15 text-rose-700 dark:text-rose-300",
];

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  t,
}: ConversationItemProps) {
  const dateLocale = getDateLocale(useLocale());
  const { maskPhones } = useAuth();
  const contact = conversation.contact;
  const formattedPhone = contact?.phone
    ? formatMobilePhone(maskPhoneNumber(contact.phone, maskPhones))
    : "";
  const displayName = contact?.name || formattedPhone || t("unknown");
  const initials = contact?.name
    ? contact.name.trim().charAt(0).toUpperCase()
    : "#";
  const toneIdx =
    displayName.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0) %
    AVATAR_TONES.length;

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeAgo = formatCompactTimestamp(conversation.last_message_at, dateLocale);

  // Sync unsent message draft from localStorage so "Draft: ..." appears in list
  const draftText =
    typeof window !== "undefined"
      ? window.localStorage.getItem(`wacrm:draft:${conversation.id}`)?.trim() || ""
      : "";

  return (
    <button
      onClick={handleClick}
      className={cn(
        "flex w-full min-w-0 items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/50 active:bg-muted/80",
        isActive && "border-l-2 border-primary bg-muted/70"
      )}
    >
      {/* Avatar */}
      <div
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
          contact?.avatar_url ? "bg-muted" : AVATAR_TONES[toneIdx],
        )}
      >
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-11 w-11 rounded-full object-cover"
          />
        ) : contact?.name ? (
          initials
        ) : (
          <User className="h-5 w-5 opacity-80" />
        )}
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "truncate text-sm text-foreground",
              conversation.unread_count > 0 ? "font-bold" : "font-medium",
            )}
          >
            {displayName}
          </span>
          <span
            className={cn(
              "shrink-0 text-[11px]",
              conversation.unread_count > 0
                ? "font-semibold text-[#00a884]"
                : "text-muted-foreground",
            )}
          >
            {timeAgo}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {draftText ? (
              <>
                <span className="font-semibold text-[#00a884]">Draft: </span>
                <span className="text-foreground/80">{draftText}</span>
              </>
            ) : (
              previewText(conversation.last_message_text, t("noMessagesYet"))
            )}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {((conversation as Conversation & { last_replied_by?: string }).last_replied_by === "ai" ||
              (conversation as Conversation & { last_replied_by?: string }).last_replied_by === "bot") && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                AI
              </span>
            )}
            {conversation.unread_count > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#00a884] px-1.5 text-[10px] font-bold text-white">
                {conversation.unread_count > 99 ? "99+" : conversation.unread_count}
              </span>
            )}
            {conversation.status === "closed" && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                Closed
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}
