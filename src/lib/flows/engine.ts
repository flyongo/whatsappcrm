/**
 * Flow runner.
 *
 * The single entry point `dispatchInboundToFlows` is called by the
 * WhatsApp webhook on every inbound message *for an account that has
 * opted into the Flows beta*. It decides whether the message belongs
 * to an active conversation flow (advance it) or matches the entry
 * trigger of an active flow (start a new run) — and reports back to
 * the webhook so the webhook knows whether to also fire automations.
 *
 * Architecture in a sentence: the runner walks the customer through
 * a DB-stored node graph, suspending only at nodes that need
 * customer input. Each tap or text reply wakes it back up.
 *
 * What lives here vs elsewhere:
 *   - Pure decision logic (which button matched, where to advance to,
 *     when to fallback) — here.
 *   - DB shape (table reads/writes) — here.
 *   - Meta API calls — `meta-send.ts` (engineSendInteractive*).
 *   - Policy resolution (reprompt vs handoff vs end) — `fallback.ts`.
 *   - Type definitions — `types.ts`.
 *
 * Concurrency model:
 *   - Idempotency on `meta_message_id`: the runner refuses to advance
 *     an active run twice for the same Meta message — protects against
 *     Meta's retries.
 *   - Optimistic UPDATE with `current_node_key` precondition: two
 *     simultaneous taps for the same run collide at the DB layer; the
 *     second is a no-op.
 *   - Partial unique index `idx_one_active_run_per_contact`: two
 *     simultaneous starts for the same contact collide; the second
 *     INSERT raises 23505 and the runner catches & exits.
 */

import { supabaseAdmin } from "./admin-client";
import {
  engineSendInteractiveButtons,
  engineSendInteractiveList,
  engineSendMedia,
  engineSendText,
} from "./meta-send";
import { decideFallback, resolveFallbackPolicy } from "./fallback";
import { addContactTagAndDispatch } from "@/lib/contacts/tag-events";
import { removeContactTag } from "@/lib/contacts/tag-write";
import { checkRunTimeout, markRunTimedOut, type RunTimeoutCheck } from "./timeout";
import { isDeliverableUrl } from "@/lib/webhooks/ssrf";
import {
  formatFlightListDescription,
  formatFlightListTitle,
  negotiateBestNetFare,
  readJsonPath,
  searchFlights,
} from "@/lib/travel/flight-providers";
import { createTravelBooking } from "@/lib/travel/bookings";
import { loadDefaultConnector } from "@/lib/travel/connectors";
import { decryptCrmSecrets } from "@/lib/connectors/crm-connectors";
import { loadAccountMetaCredentials } from "./meta-send";
import {
  sendProductListMessage,
  sendProductMessage,
  sendWhatsAppFlowMessage,
} from "@/lib/whatsapp/meta-api";
import { trackCustomEvent } from "@/lib/events/engine";
import { resolveContactSendTarget } from "@/lib/whatsapp/wa-identity";
import type { CrmConnectorRow } from "@/lib/connectors/types";
import type { FlightOfferSummary, TourPackage } from "@/lib/travel/types";
import {
  type CalculateValuesNodeConfig,
  type ClearVariableNodeConfig,
  type CodOrderActionNodeConfig,
  type PassConversionEventNodeConfig,
  type SendCatalogNodeConfig,
  type SendPaymentLinkFlowNodeConfig,
  type SendProductNodeConfig,
  type SendWaFormNodeConfig,
  type WebhookTriggerNodeConfig,
  type AdReferralTriggerConfig,
  type CollectInputNodeConfig,
  type ConditionNodeConfig,
  type CreatePaymentBookingNodeConfig,
  type DelayNodeConfig,
  type DispatchInboundInput,
  type DispatchInboundResult,
  type FlightSearchNodeConfig,
  type FlowNodeRow,
  type FlowRow,
  type FlowRunRow,
  type HttpFetchNodeConfig,
  type MetaCapiNodeConfig,
  type NegotiateFareNodeConfig,
  type ParsedInbound,
  type SendButtonsNodeConfig,
  type SendListNodeConfig,
  type SendMediaNodeConfig,
  type SendMessageNodeConfig,
  type SetAttributeNodeConfig,
  type SetTagNodeConfig,
  type StartNodeConfig,
  type TourCatalogNodeConfig,
  type KeywordTriggerConfig,
  AUTO_ADVANCING_NODE_TYPES,
  MAX_NODES_PER_ADVANCE,
} from "./types";

// ============================================================
// Pure helpers — extracted so engine.test.ts can exercise them
// without a Supabase / Meta mock.
// ============================================================

/**
 * Given a node + the customer's reply_id, return the next_node_key
 * to advance to, or `null` if no option matches.
 */
export function matchReplyId(
  node: { node_type: string; config: Record<string, unknown> },
  reply_id: string,
): string | null {
  if (node.node_type === "send_buttons") {
    const cfg = node.config as unknown as SendButtonsNodeConfig;
    const hit = cfg.buttons?.find((b) => b.reply_id === reply_id);
    return hit?.next_node_key ?? null;
  }
  if (node.node_type === "send_list") {
    const cfg = node.config as unknown as SendListNodeConfig;
    for (const section of cfg.sections ?? []) {
      const hit = section.rows?.find((r) => r.reply_id === reply_id);
      if (hit) return hit.next_node_key;
    }
    return null;
  }
  return null;
}

/**
 * Case-insensitive contains/exact match against a list of keywords.
 * Used by the trigger evaluator. Stable enough that the v3 builder
 * UI can preview matches by passing canned strings.
 */
export function matchesKeywordTrigger(
  text: string,
  cfg: KeywordTriggerConfig,
): boolean {
  if (!text || !cfg.keywords?.length) return false;
  const matchType = cfg.match_type ?? "contains";
  const haystack = cfg.case_sensitive ? text : text.toLowerCase();
  for (const raw of cfg.keywords) {
    if (!raw) continue;
    const needle = cfg.case_sensitive ? raw : raw.toLowerCase();
    if (matchType === "exact" ? haystack === needle : haystack.includes(needle)) {
      return true;
    }
  }
  return false;
}

/**
 * The strings an inbound message offers to a flow's *entry* trigger.
 *
 * Typed text offers itself. A button / list tap offers two: the visible
 * title — what the customer would have typed had the button not been
 * there — and the stable reply_id, because the automation engine's
 * `interactive_reply` trigger routes on the id, so an author moving a
 * menu into a flow reaches for the same value.
 *
 * Matching the id does mean a keyword that happens to be a substring of
 * an id can fire (ids are author-controlled slugs, defaulting to
 * `btn_1`). That is the same substring semantic keyword triggers
 * already have for typed text, and the alternative — ignoring the id —
 * silently breaks the author who keyed on it.
 */
export function entryTriggerTexts(message: ParsedInbound): string[] {
  if (message.kind === "text") return [message.text];
  return [...new Set([message.reply_title, message.reply_id])].filter(
    (v): v is string => Boolean(v && v.trim()),
  );
}

/** Nodes that advance to a next_node_key without waiting for input. */
export function isAutoAdvancing(node_type: string): boolean {
  return AUTO_ADVANCING_NODE_TYPES.has(node_type);
}

export type ActiveRunClosure =
  | { kind: "cancel"; reason: "flow_not_active" | "current_node_removed" }
  | { kind: "fail"; reason: "active_run_missing_current_node" }
  | { kind: "timeout"; check: RunTimeoutCheck };

export function closureForActiveRun(args: {
  run: Pick<FlowRunRow, "current_node_key" | "last_advanced_at">;
  flow: Pick<FlowRow, "status" | "fallback_policy"> | null;
  nodeKeys: ReadonlySet<string> | { has(key: string): boolean };
  now: Date;
}): ActiveRunClosure | null {
  if (!args.flow || args.flow.status !== "active") {
    return { kind: "cancel", reason: "flow_not_active" };
  }
  const check = checkRunTimeout(
    args.run.last_advanced_at,
    args.flow.fallback_policy,
    args.now,
  );
  if (check.timedOut) return { kind: "timeout", check };
  if (!args.run.current_node_key) {
    return { kind: "fail", reason: "active_run_missing_current_node" };
  }
  if (!args.nodeKeys.has(args.run.current_node_key)) {
    return { kind: "cancel", reason: "current_node_removed" };
  }
  return null;
}

/** Nodes that send a prompt and suspend awaiting a customer reply. */
export function isSuspending(node_type: string): boolean {
  return (
    node_type === "send_buttons" ||
    node_type === "send_list" ||
    node_type === "collect_input" ||
    node_type === "flight_search" ||
    node_type === "tour_catalog"
  );
}

/** Nodes that end the run. */
export function isTerminal(node_type: string): boolean {
  return node_type === "handoff" || node_type === "end";
}

/**
 * Evaluate a `condition` node's predicate against the current run
 * state. Exported pure for unit testing — the engine wraps it with a
 * DB lookup for `tag` / `contact_field` subjects.
 */
export function evaluateConditionPredicate(args: {
  operator: ConditionNodeConfig["operator"];
  /**
   * Resolved value of the subject. `undefined` means the subject is
   * absent (no var with that key / no such tag / contact field is
   * null). Pure function: caller does the DB lookup.
   */
  subjectValue: string | undefined;
  /** The configured comparison value, when applicable. */
  configValue: string | undefined;
}): boolean {
  switch (args.operator) {
    case "present":
      return args.subjectValue !== undefined && args.subjectValue !== "";
    case "absent":
      return args.subjectValue === undefined || args.subjectValue === "";
    case "equals":
      if (args.subjectValue === undefined) return false;
      return args.subjectValue === (args.configValue ?? "");
    case "contains":
      if (args.subjectValue === undefined) return false;
      return args.subjectValue.includes(args.configValue ?? "");
  }
}

// ============================================================
// DB I/O — wrapped in tiny helpers so the dispatch flow stays
// readable. Errors surface as thrown — the entry point catches.
// ============================================================

type AdminClient = ReturnType<typeof supabaseAdmin>;

async function loadActiveRunForContact(
  db: AdminClient,
  accountId: string,
  contactId: string,
): Promise<FlowRunRow | null> {
  // The partial unique index `idx_one_active_run_per_contact` was
  // rebuilt in migration 017 over `(account_id, contact_id)` — so
  // "two active runs for one contact in one account" is impossible
  // by design. But a future migration glitch or manual SQL could
  // create one, and .maybeSingle() throws on >1 row — which would
  // kill dispatch for that contact's webhook entirely. .limit(1) is
  // forgiving: pick the newest, let the cron sweep clean up the
  // stale one.
  const { data, error } = await db
    .from("flow_runs")
    .select("*")
    .eq("account_id", accountId)
    .eq("contact_id", contactId)
    .eq("status", "active")
    .order("started_at", { ascending: false })
    .limit(1);
  if (error) {
    console.error("[flows] loadActiveRunForContact error:", error.message);
    return null;
  }
  const rows = (data as FlowRunRow[] | null) ?? [];
  return rows[0] ?? null;
}

async function loadFlow(
  db: AdminClient,
  flowId: string,
): Promise<FlowRow | null> {
  const { data, error } = await db
    .from("flows")
    .select("*")
    .eq("id", flowId)
    .maybeSingle();
  if (error) throw new Error(`loadFlow failed: ${error.message}`);
  return (data as FlowRow | null) ?? null;
}

/**
 * Load every node of a flow in one round trip and key them by
 * `node_key`. The advance loop is then in-memory — a 5-node
 * auto-advancing chain costs one SELECT, not five.
 */
async function loadAllNodes(
  db: AdminClient,
  flowId: string,
): Promise<Map<string, FlowNodeRow>> {
  const { data, error } = await db
    .from("flow_nodes")
    .select("*")
    .eq("flow_id", flowId);
  if (error) throw new Error(`loadAllNodes failed: ${error.message}`);
  const map = new Map<string, FlowNodeRow>();
  for (const row of (data ?? []) as FlowNodeRow[]) {
    map.set(row.node_key, row);
  }
  return map;
}

async function logEvent(
  db: AdminClient,
  flowRunId: string,
  event_type:
    | "started"
    | "node_entered"
    | "message_sent"
    | "reply_received"
    | "fallback_fired"
    | "handoff"
    | "timeout"
    | "error"
    | "completed",
  node_key: string | null,
  payload: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await db.from("flow_run_events").insert({
    flow_run_id: flowRunId,
    event_type,
    node_key,
    payload,
  });
  if (error) {
    // Logging failure is non-fatal — surface but don't throw.
    console.error("[flows] logEvent error:", error.message);
  }
}

/**
 * Idempotency check — has a `reply_received` event with this Meta
 * message_id already been recorded for any of the contact's flow
 * runs? If yes, the inbound is a duplicate (Meta retry) and we
 * exit without re-advancing.
 *
 * Implementation note: scoped to runs belonging to this user/contact
 * so the lookup is cheap (the index on flow_run_events(flow_run_id,
 * event_type) plus the small set of runs per contact).
 */
async function isDuplicateInbound(
  db: AdminClient,
  accountId: string,
  contactId: string,
  metaMessageId: string,
): Promise<boolean> {
  // Fetch ALL run ids for this contact in this account (active +
  // historical). Bounded by how many flows the customer has been
  // through — small.
  const { data: runs } = await db
    .from("flow_runs")
    .select("id")
    .eq("account_id", accountId)
    .eq("contact_id", contactId);
  if (!runs?.length) return false;
  const runIds = runs.map((r) => (r as { id: string }).id);

  const { count } = await db
    .from("flow_run_events")
    .select("id", { count: "exact", head: true })
    .in("flow_run_id", runIds)
    .eq("event_type", "reply_received")
    .filter("payload->>meta_message_id", "eq", metaMessageId);
  return (count ?? 0) > 0;
}

async function findEntryFlow(
  db: AdminClient,
  accountId: string,
  message: ParsedInbound,
  isFirstInbound: boolean,
  ctwaSourceId?: string,
): Promise<FlowRow | null> {
  const candidates = entryTriggerTexts(message);

  // PREMIUM Multiple Meta-Ad Chatflow Triggers: check Ads Manager ad -> flow mapping first
  if (ctwaSourceId) {
    const { data: mappedAd } = await db
      .from("ads_campaigns")
      .select("trigger_flow_id")
      .eq("account_id", accountId)
      .eq("meta_ad_id", ctwaSourceId)
      .eq("status", "active")
      .not("trigger_flow_id", "is", null)
      .limit(1)
      .maybeSingle();
    const mappedFlowId = (mappedAd as { trigger_flow_id?: string } | null)?.trigger_flow_id;
    if (mappedFlowId) {
      const mappedFlow = await loadFlow(db, mappedFlowId);
      if (mappedFlow && mappedFlow.status === "active") return mappedFlow;
    }
  }

  const { data: flows, error } = await db
    .from("flows")
    .select("*")
    .eq("account_id", accountId)
    .eq("status", "active")
    .order("created_at", { ascending: true });
  if (error || !flows) return null;

  const typed = flows as FlowRow[];
  for (const flow of typed) {
    if (flow.trigger_type === "ad_referral" && ctwaSourceId) {
      const cfg = flow.trigger_config as AdReferralTriggerConfig;
      const adIds = Array.isArray(cfg.meta_ad_ids)
        ? cfg.meta_ad_ids.map((id) => id.trim()).filter(Boolean)
        : [];
      if (adIds.length === 0 || adIds.includes(ctwaSourceId)) {
        return flow;
      }
    } else if (flow.trigger_type === "keyword" || flow.trigger_type === "ai_keywords") {
      const cfg = flow.trigger_config as KeywordTriggerConfig;
      const effectiveCfg: KeywordTriggerConfig =
        flow.trigger_type === "ai_keywords"
          ? { ...cfg, match_type: "contains", case_sensitive: false }
          : cfg;
      if (candidates.some((text) => matchesKeywordTrigger(text, effectiveCfg))) {
        return flow;
      }
    } else if (flow.trigger_type === "first_inbound_message" && isFirstInbound) {
      return flow;
    }
  }
  return null;
}

// ============================================================
// Node executors — each handles ONE node type. send_buttons and
// send_list also persist `last_prompt_message_id` so the inbox
// thread can quote the prompt the customer is replying to.
// ============================================================

async function sendButtonsAndSuspend(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowNodeRow,
): Promise<{ outcome: "advanced"; node_key: string }> {
  const cfg = node.config as unknown as SendButtonsNodeConfig;
  // Every customer-visible string is interpolated against run.vars —
  // same treatment send_message / collect_input already get (#553).
  // `reply_id` is deliberately NOT interpolated: it is the routing key
  // matchReplyId compares the tapped button against, so it must reach
  // Meta byte-for-byte as authored. Interpolation can push a title past
  // Meta's 20-char cap; meta-api's validator throws a descriptive error
  // and the caller logs it — we never truncate silently.
  const { whatsapp_message_id } = await engineSendInteractiveButtons({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: interpolateVars(cfg.text, run.vars),
    headerText: interpolateOptionalVars(cfg.header_text, run.vars),
    footerText: interpolateOptionalVars(cfg.footer_text, run.vars),
    buttons: cfg.buttons.map((b) => ({
      id: b.reply_id,
      title: interpolateVars(b.title, run.vars),
    })),
  });
  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "send_buttons",
    whatsapp_message_id,
  });
  // Look up our internal message id so we can stash it on the run.
  // Cheap — indexed on `messages.message_id`.
  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
  return { outcome: "advanced", node_key: node.node_key };
}

async function sendListAndSuspend(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowNodeRow,
): Promise<{ outcome: "advanced"; node_key: string }> {
  const cfg = node.config as unknown as SendListNodeConfig;
  // See sendButtonsAndSuspend — interpolate every visible string,
  // never the row `reply_id`.
  const { whatsapp_message_id } = await engineSendInteractiveList({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: interpolateVars(cfg.text, run.vars),
    buttonLabel: interpolateVars(cfg.button_label, run.vars),
    headerText: interpolateOptionalVars(cfg.header_text, run.vars),
    footerText: interpolateOptionalVars(cfg.footer_text, run.vars),
    sections: cfg.sections.map((s) => ({
      title: interpolateOptionalVars(s.title, run.vars),
      rows: s.rows.map((r) => ({
        id: r.reply_id,
        title: interpolateVars(r.title, run.vars),
        description: interpolateOptionalVars(r.description, run.vars),
      })),
    })),
  });
  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "send_list",
    whatsapp_message_id,
  });
  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
  return { outcome: "advanced", node_key: node.node_key };
}

async function persistRunVars(
  db: AdminClient,
  run: FlowRunRow,
  patch: Record<string, unknown>,
): Promise<void> {
  const nextVars = { ...run.vars, ...patch };
  run.vars = nextVars;
  await db.from("flow_runs").update({ vars: nextVars }).eq("id", run.id);
}

async function sendFlightListPrompt(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowNodeRow,
  offers: FlightOfferSummary[],
  cfg: FlightSearchNodeConfig,
): Promise<void> {
  const offlineTitle = (cfg.offline_button_title || "Request Offline Quote").slice(
    0,
    24,
  );
  const flightRows = offers.slice(0, 8).map((offer, idx) => ({
    id: `flight_${idx}`,
    title: formatFlightListTitle(offer),
    description: formatFlightListDescription(offer),
  }));
  const sections: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }> = [];
  if (flightRows.length > 0) {
    sections.push({ title: "Available Flights", rows: flightRows });
  }
  sections.push({
    title: "Need Custom Help?",
    rows: [
      {
        id: "flight_offline",
        title: offlineTitle,
        description: "Get a manual fare quote from our travel desk",
      },
    ],
  });

  const { whatsapp_message_id } = await engineSendInteractiveList({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: interpolateVars(cfg.prompt_text, run.vars),
    buttonLabel: (cfg.button_label || "Select Flight").slice(0, 20),
    sections,
  });

  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "flight_search",
    whatsapp_message_id,
    offer_count: flightRows.length,
  });

  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
}

async function sendTourCatalogPrompt(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowNodeRow,
  packages: TourPackage[],
  cfg: TourCatalogNodeConfig,
): Promise<void> {
  const rows = packages.slice(0, 10).map((pkg, idx) => {
    const titleRaw = `${pkg.title}`;
    const descRaw = `${pkg.destination} · ${pkg.duration_days}D/${pkg.duration_nights}N · ${pkg.currency} ${pkg.price_amount}`;
    return {
      id: `tour_${idx}`,
      title: titleRaw.length <= 24 ? titleRaw : titleRaw.slice(0, 24),
      description: descRaw.length <= 72 ? descRaw : descRaw.slice(0, 72),
    };
  });

  const { whatsapp_message_id } = await engineSendInteractiveList({
    accountId: run.account_id,
    userId: run.user_id,
    conversationId: run.conversation_id!,
    contactId: run.contact_id!,
    bodyText: interpolateVars(cfg.prompt_text, run.vars),
    buttonLabel: (cfg.button_label || "View Packages").slice(0, 20),
    sections: [{ title: "Tour Packages", rows }],
  });

  await logEvent(db, run.id, "message_sent", node.node_key, {
    node_type: "tour_catalog",
    whatsapp_message_id,
    package_count: rows.length,
  });

  const { data: msg } = await db
    .from("messages")
    .select("id")
    .eq("message_id", whatsapp_message_id)
    .maybeSingle();
  await db
    .from("flow_runs")
    .update({
      last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
    })
    .eq("id", run.id);
}

async function executeHandoff(
  db: AdminClient,
  run: FlowRunRow,
  node: FlowNodeRow,
): Promise<void> {
  const cfg = node.config as { assign_to?: string; note?: string };
  const convUpdate: Record<string, unknown> = {
    status: "pending",
    updated_at: new Date().toISOString(),
  };
  if (cfg.assign_to) convUpdate.assigned_agent_id = cfg.assign_to;
  if (run.conversation_id) {
    await db
      .from("conversations")
      .update(convUpdate)
      .eq("id", run.conversation_id);
  }
  await logEvent(db, run.id, "handoff", node.node_key, {
    note: cfg.note ?? null,
    assigned_to: cfg.assign_to ?? null,
  });
  await endRun(db, run.id, "handed_off", "handoff_node");
}

/**
 * Resolve a condition node's subject value from DB / run state, then
 * call the pure `evaluateConditionPredicate`. Splits out so the
 * predicate itself stays unit-testable without a Supabase mock.
 *
 * Subject sources:
 *   - `var` → `flow_runs.vars[subject_key]` (captured by collect_input
 *     or http_fetch in v2).
 *   - `tag` → present iff `contact_tags(contact_id, tag_id)` exists.
 *     `subject_key` IS the tag UUID; the SELECT returns 1 row or 0.
 *   - `contact_field` → one of name/email/phone/company on `contacts`.
 */
async function evaluateConditionNode(
  db: AdminClient,
  run: FlowRunRow,
  cfg: ConditionNodeConfig,
): Promise<boolean> {
  let subjectValue: string | undefined;
  if (cfg.subject === "var") {
    const v = run.vars[cfg.subject_key];
    subjectValue = typeof v === "string" ? v : v === undefined ? undefined : String(v);
  } else if (cfg.subject === "tag") {
    const { count } = await db
      .from("contact_tags")
      .select("contact_id", { count: "exact", head: true })
      .eq("contact_id", run.contact_id!)
      .eq("tag_id", cfg.subject_key);
    // For tags, "present" really is the only meaningful test — the
    // `present`/`absent` operators are the natural fit. equals/contains
    // against a tag UUID would still work mechanically (compare its
    // existence to the value).
    subjectValue = (count ?? 0) > 0 ? cfg.subject_key : undefined;
  } else {
    const ALLOWED = ["name", "email", "phone", "company"] as const;
    type AllowedField = (typeof ALLOWED)[number];
    if (!ALLOWED.includes(cfg.subject_key as AllowedField)) {
      throw new Error(`unsupported contact_field: ${cfg.subject_key}`);
    }
    const { data } = await db
      .from("contacts")
      .select(cfg.subject_key)
      .eq("id", run.contact_id!)
      .maybeSingle();
    const raw = (data as Record<string, unknown> | null)?.[cfg.subject_key];
    subjectValue = typeof raw === "string" && raw.length > 0 ? raw : undefined;
  }
  return evaluateConditionPredicate({
    operator: cfg.operator,
    subjectValue,
    configValue: cfg.value,
  });
}

/**
 * Tiny `{{vars.foo}}` interpolation. Used by send_message + collect_input
 * prompt text so a captured `name` can show up in the next prompt
 * ("Thanks {{vars.name}}, what's your email?"). Missing vars render as
 * empty string — the same behavior as the automations engine.
 */
function interpolateVars(template: string, vars: Record<string, unknown>): string {
  if (!template) return "";
  return template.replace(/\{\{vars\.([a-zA-Z0-9_]+)\}\}/g, (_, key) => {
    const v = vars[key];
    return v === undefined || v === null ? "" : String(v);
  });
}

/**
 * `interpolateVars` for optional config fields (header_text, footer_text,
 * list section titles, row descriptions). An absent field stays absent
 * — `interpolateVars(undefined)` would return "" and meta-api treats
 * header/footer/description by truthiness, so "" is harmless there, but
 * keeping `undefined` means the payload we log and send matches what
 * the author configured rather than sprouting empty strings.
 */
function interpolateOptionalVars(
  template: string | undefined,
  vars: Record<string, unknown>,
): string | undefined {
  return template === undefined || template === null
    ? undefined
    : interpolateVars(template, vars);
}

async function endRun(
  db: AdminClient,
  runId: string,
  status: "completed" | "handed_off" | "cancelled" | "failed",
  reason: string,
): Promise<void> {
  await db
    .from("flow_runs")
    .update({
      status,
      ended_at: new Date().toISOString(),
      end_reason: reason,
    })
    .eq("id", runId)
    .eq("status", "active");
}

// ============================================================
// The synchronous advance loop. Walks through auto-advance nodes
// until it hits one that suspends (send_buttons/send_list) or
// terminates (handoff/end). Each suspending node persists the
// new current_node_key before returning.
// ============================================================

async function advanceFromNodeKey(
  db: AdminClient,
  run: FlowRunRow,
  startNodeKey: string,
  nodes: Map<string, FlowNodeRow>,
): Promise<{ outcome: "advanced" | "completed" | "handed_off" }> {
  let currentKey: string | null = startNodeKey;
  for (let safety = 0; safety < MAX_NODES_PER_ADVANCE; safety += 1) {
    if (!currentKey) {
      await logEvent(db, run.id, "error", null, {
        reason: "next_node_key was null mid-advance",
      });
      await endRun(db, run.id, "failed", "missing_next_node");
      return { outcome: "completed" };
    }
    const node: FlowNodeRow | null = nodes.get(currentKey) ?? null;
    if (!node) {
      await logEvent(db, run.id, "error", currentKey, {
        reason: "node_not_found",
      });
      await endRun(db, run.id, "failed", "node_not_found");
      return { outcome: "completed" };
    }
    await logEvent(db, run.id, "node_entered", node.node_key, {
      node_type: node.node_type,
    });

    if (node.node_type === "start") {
      currentKey = (node.config as unknown as StartNodeConfig).next_node_key;
      continue;
    }
    if (node.node_type === "send_message") {
      const cfg = node.config as unknown as SendMessageNodeConfig;
      try {
        const { whatsapp_message_id } = await engineSendText({
          accountId: run.account_id,
    userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          text: interpolateVars(cfg.text, run.vars),
        });
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "send_message",
          whatsapp_message_id,
        });
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_text_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_text_failed");
        return { outcome: "completed" };
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_media") {
      const cfg = node.config as unknown as SendMediaNodeConfig;
      try {
        const { whatsapp_message_id } = await engineSendMedia({
          accountId: run.account_id,
    userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          kind: cfg.media_type,
          link: cfg.media_url,
          caption: cfg.caption
            ? interpolateVars(cfg.caption, run.vars)
            : undefined,
          filename: cfg.filename,
        });
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "send_media",
          media_type: cfg.media_type,
          whatsapp_message_id,
        });
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_media_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_media_failed");
        return { outcome: "completed" };
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "collect_input") {
      // Send the prompt and suspend. Customer's next TEXT reply will
      // wake us up via handleReplyForActiveRun's collect_input branch.
      const cfg = node.config as unknown as CollectInputNodeConfig;
      try {
        const { whatsapp_message_id } = await engineSendText({
          accountId: run.account_id,
    userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          text: interpolateVars(cfg.prompt_text, run.vars),
        });
        await logEvent(db, run.id, "message_sent", node.node_key, {
          node_type: "collect_input",
          whatsapp_message_id,
        });
        const { data: msg } = await db
          .from("messages")
          .select("id")
          .eq("message_id", whatsapp_message_id)
          .maybeSingle();
        await db
          .from("flow_runs")
          .update({
            last_prompt_message_id: (msg as { id: string } | null)?.id ?? null,
            ...(typeof cfg.timeout_seconds === "number" &&
            cfg.timeout_seconds > 0 &&
            cfg.timeout_next_node_key
              ? {
                  timeout_at: new Date(
                    Date.now() + cfg.timeout_seconds * 1000,
                  ).toISOString(),
                  timeout_next_node_key: cfg.timeout_next_node_key,
                }
              : { timeout_at: null, timeout_next_node_key: null }),
          })
          .eq("id", run.id);
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "collect_input_prompt_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "collect_input_prompt_failed");
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "condition") {
      const cfg = node.config as unknown as ConditionNodeConfig;
      let branch: "true" | "false";
      try {
        branch = (await evaluateConditionNode(db, run, cfg))
          ? "true"
          : "false";
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "condition_evaluation_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "condition_evaluation_failed");
        return { outcome: "completed" };
      }
      currentKey =
        branch === "true" ? cfg.true_next : cfg.false_next;
      await logEvent(db, run.id, "node_entered", node.node_key, {
        condition_result: branch,
        advancing_to: currentKey,
      });
      continue;
    }
    if (node.node_type === "set_tag") {
      const cfg = node.config as unknown as SetTagNodeConfig;
      try {
        if (cfg.mode === "add") {
          await addContactTagAndDispatch({
            db,
            accountId: run.account_id,
            contactId: run.contact_id!,
            tagId: cfg.tag_id,
            context: {
              conversation_id: run.conversation_id ?? undefined,
              vars: run.vars,
            },
          });
        } else {
          await removeContactTag(db, {
            accountId: run.account_id,
            contactId: run.contact_id!,
            tagId: cfg.tag_id,
          });
        }
      } catch (err) {
        // Non-fatal — log + advance. A tag-write failure shouldn't
        // strand the customer mid-flow.
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "set_tag_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "delay") {
      const cfg = node.config as unknown as DelayNodeConfig;
      const delaySec = Math.max(5, Number(cfg.delay_seconds) || 60);
      const resumeAt = new Date(Date.now() + delaySec * 1000).toISOString();
      await db
        .from("flow_runs")
        .update({
          current_node_key: node.node_key,
          resume_at: resumeAt,
          pending_next_node_key: cfg.next_node_key || null,
          last_advanced_at: new Date().toISOString(),
        })
        .eq("id", run.id);
      await logEvent(db, run.id, "node_entered", node.node_key, {
        node_type: "delay",
        delay_seconds: delaySec,
        resume_at: resumeAt,
      });
      return { outcome: "advanced" };
    }
    if (node.node_type === "set_attribute") {
      const cfg = node.config as unknown as SetAttributeNodeConfig;
      const resolvedValue = interpolateVars(cfg.value ?? "", run.vars);
      const attr = (cfg.attribute ?? "").trim();
      if (attr && run.contact_id) {
        if (["name", "email", "company", "lead_stage"].includes(attr)) {
          await db
            .from("contacts")
            .update({ [attr]: resolvedValue })
            .eq("id", run.contact_id);
        } else {
          await db
            .from("contact_custom_values")
            .upsert(
              {
                contact_id: run.contact_id,
                custom_field_id: attr,
                value: resolvedValue,
              },
              { onConflict: "contact_id,custom_field_id" },
            );
        }
        await persistRunVars(db, run, { [attr]: resolvedValue });
      }
      await logEvent(db, run.id, "node_entered", node.node_key, {
        node_type: "set_attribute",
        attribute: attr,
      });
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "meta_capi") {
      const cfg = node.config as unknown as MetaCapiNodeConfig;
      try {
        const { data: capiRow } = await db
          .from("crm_connectors")
          .select("*")
          .eq("account_id", run.account_id)
          .eq("provider", "meta_capi")
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();
        if (capiRow) {
          const row = capiRow as CrmConnectorRow;
          const secrets = decryptCrmSecrets(row);
          const pixelId = String(row.config?.pixel_id ?? "").trim();
          const token = secrets.access_token;
          if (pixelId && token) {
            const valNum = cfg.value_var ? Number(run.vars[cfg.value_var] ?? 0) : 0;
            await fetch(`https://graph.facebook.com/v27.0/${pixelId}/events`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                access_token: token,
                data: [
                  {
                    event_name: cfg.event_name || "Lead",
                    event_time: Math.floor(Date.now() / 1000),
                    action_source: "business_messaging",
                    messaging_channel: "whatsapp",
                    custom_data: {
                      currency: cfg.currency || "INR",
                      value: Number.isFinite(valNum) ? valNum : 0,
                    },
                  },
                ],
              }),
            });
          }
        }
      } catch (capiErr) {
        console.warn("[flows] meta_capi send skipped:", capiErr);
      }
      await logEvent(db, run.id, "node_entered", node.node_key, {
        node_type: "meta_capi",
        event_name: cfg.event_name || "Lead",
      });
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_buttons") {
      // Same failure contract as send_message / send_media /
      // collect_input above: log + fail the run. Previously an
      // exception here (Meta error, or meta-api's length validation —
      // now reachable via interpolation, see sendButtonsAndSuspend)
      // escaped to dispatchInboundToFlows' catch, which only
      // console.error'd and left the run active + stuck on the prior
      // node with nothing in flow_run_events.
      try {
        await sendButtonsAndSuspend(db, run, node);
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_buttons_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_buttons_failed");
        return { outcome: "completed" };
      }
      // Persist the new current_node_key via optimistic UPDATE.
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "send_list") {
      try {
        await sendListAndSuspend(db, run, node);
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "send_list_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "send_list_failed");
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "http_fetch") {
      const cfg = node.config as unknown as HttpFetchNodeConfig;
      const targetUrl = interpolateVars(cfg.url, run.vars).trim();
      try {
        if (!targetUrl || !(await isDeliverableUrl(targetUrl))) {
          throw new Error("URL failed SSRF or protocol validation");
        }
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(cfg.headers ?? {})) {
          if (k.trim()) headers[k.trim()] = interpolateVars(String(v), run.vars);
        }
        const method = cfg.method || "GET";
        const body =
          method === "GET" || !cfg.body_template
            ? undefined
            : interpolateVars(cfg.body_template, run.vars);
        if (body && !headers["Content-Type"] && !headers["content-type"]) {
          headers["Content-Type"] = "application/json";
        }
        const res = await fetch(targetUrl, {
          method,
          headers,
          body,
          redirect: "manual",
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json().catch(() => null)) as unknown;
        const patch: Record<string, unknown> = {};
        if (json && Array.isArray(cfg.response_mappings)) {
          for (const m of cfg.response_mappings) {
            if (!m.var_key || !m.json_path) continue;
            const val = readJsonPath(json, m.json_path);
            if (val !== undefined) patch[m.var_key] = val;
          }
        }
        if (Object.keys(patch).length > 0) {
          await persistRunVars(db, run, patch);
        }
        await logEvent(db, run.id, "node_entered", node.node_key, {
          node_type: "http_fetch",
          status: res.status,
          mapped_keys: Object.keys(patch),
        });
        currentKey = cfg.next_node_key;
        continue;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "http_fetch_failed",
          detail,
        });
        await persistRunVars(db, run, { http_fetch_error: detail });
        if (cfg.error_next_node_key) {
          currentKey = cfg.error_next_node_key;
          continue;
        }
        await endRun(db, run.id, "failed", "http_fetch_failed");
        return { outcome: "completed" };
      }
    }
    if (node.node_type === "flight_search") {
      const cfg = node.config as unknown as FlightSearchNodeConfig;
      const origin = String(run.vars[cfg.origin_var || "origin"] ?? "");
      const destination = String(
        run.vars[cfg.destination_var || "destination"] ?? "",
      );
      const departureDate = String(
        run.vars[cfg.departure_date_var || "departure_date"] ?? "",
      );
      const passengers = Math.max(
        1,
        Number(run.vars[cfg.passengers_var || "passengers"] ?? 1) || 1,
      );

      const searchResult = await searchFlights(db, run.account_id, {
        origin,
        destination,
        departure_date: departureDate,
        passengers,
        connector_id: cfg.connector_id,
      });

      if (searchResult.offers.length === 0) {
        await persistRunVars(db, run, {
          flight_search_mode: searchResult.mode,
          flight_search_error: searchResult.error ?? "",
          booking_mode: "offline",
        });
        currentKey = cfg.offline_next_node_key;
        continue;
      }

      await persistRunVars(db, run, {
        flight_search_mode: "live_api",
        flight_search_offers: searchResult.offers,
      });
      try {
        await sendFlightListPrompt(
          db,
          run,
          node,
          searchResult.offers,
          cfg,
        );
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "flight_search_send_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "flight_search_send_failed");
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "tour_catalog") {
      const cfg = node.config as unknown as TourCatalogNodeConfig;
      const filterTerm = cfg.destination_filter_var
        ? String(run.vars[cfg.destination_filter_var] ?? "").trim().toLowerCase()
        : "";
      const { data: pkgRows } = await db
        .from("tour_packages")
        .select("*")
        .eq("account_id", run.account_id)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(25);
      let packages = (pkgRows as TourPackage[] | null) ?? [];
      if (filterTerm) {
        const filtered = packages.filter(
          (p) =>
            p.destination.toLowerCase().includes(filterTerm) ||
            p.title.toLowerCase().includes(filterTerm),
        );
        if (filtered.length > 0) packages = filtered;
      }
      if (packages.length === 0) {
        if (cfg.empty_next_node_key) {
          currentKey = cfg.empty_next_node_key;
          continue;
        }
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "no_active_tour_packages",
        });
        await endRun(db, run.id, "failed", "no_active_tour_packages");
        return { outcome: "completed" };
      }

      const slimPackages = packages.slice(0, 10);
      await persistRunVars(db, run, {
        tour_catalog_items: slimPackages.map((p) => ({
          id: p.id,
          title: p.title,
          destination: p.destination,
          duration_days: p.duration_days,
          duration_nights: p.duration_nights,
          price_amount: Number(p.price_amount),
          currency: p.currency,
        })),
      });
      try {
        await sendTourCatalogPrompt(db, run, node, slimPackages, cfg);
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "tour_catalog_send_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "tour_catalog_send_failed");
        return { outcome: "completed" };
      }
      const advanced = await advanceCurrentNodeKey(
        db,
        run.id,
        run.current_node_key,
        node.node_key,
      );
      if (!advanced) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "lost_race_during_advance",
        });
      }
      return { outcome: "advanced" };
    }
    if (node.node_type === "negotiate_fare") {
      const cfg = node.config as unknown as NegotiateFareNodeConfig;
      const selectedOffer = run.vars.selected_flight_offer as
        | FlightOfferSummary
        | undefined;
      if (!selectedOffer) {
        currentKey = cfg.fallback_next_node_key || cfg.next_node_key;
        continue;
      }
      const departureDate = String(
        run.vars[cfg.departure_date_var || "departure_date"] ??
          selectedOffer.departure_at.slice(0, 10) ??
          "",
      );
      const passengers = Math.max(
        1,
        Number(run.vars[cfg.passengers_var || "passengers"] ?? 1) || 1,
      );
      try {
        const res = await negotiateBestNetFare(db, run.account_id, {
          quotedOffer: selectedOffer,
          departure_date: departureDate,
          passengers,
        });
        if (!res.outcome || res.outcome.savings <= 0) {
          await persistRunVars(db, run, {
            negotiated_available: false,
            quoted_price: selectedOffer.total_price,
          });
          currentKey = cfg.fallback_next_node_key || cfg.next_node_key;
          continue;
        }
        const o = res.outcome;
        await persistRunVars(db, run, {
          negotiated_available: true,
          quoted_price: o.quotedPrice,
          net_cost_price: o.netCost,
          negotiated_price: o.negotiatedPrice,
          negotiated_savings: o.savings,
          supplier_provider: o.supplierProvider,
          supplier_connector_id: o.supplierConnectorId ?? "",
          supplier_connector_name: o.supplierConnectorName ?? o.supplierProvider,
          selected_flight_offer: o.bestNetOffer,
          selected_flight_price: o.negotiatedPrice,
          selected_flight_currency: o.bestNetOffer.currency,
          selected_flight_summary: `${o.bestNetOffer.airline} ${o.bestNetOffer.flight_number} (${o.bestNetOffer.origin} → ${o.bestNetOffer.destination})`,
        });
        await logEvent(db, run.id, "node_entered", node.node_key, {
          node_type: "negotiate_fare",
          quoted_price: o.quotedPrice,
          net_cost: o.netCost,
          negotiated_price: o.negotiatedPrice,
          supplier: o.supplierProvider,
        });
        currentKey = cfg.next_node_key;
        continue;
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "negotiate_fare_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        currentKey = cfg.fallback_next_node_key || cfg.next_node_key;
        continue;
      }
    }
    if (node.node_type === "create_payment_booking") {
      const cfg = node.config as unknown as CreatePaymentBookingNodeConfig;
      try {
        const selectedOffer = run.vars.selected_flight_offer as
          | FlightOfferSummary
          | undefined;
        const rawFallbackAmount = cfg.fallback_amount_var
          ? Number(run.vars[cfg.fallback_amount_var] ?? 0)
          : 0;
        const isFlight = cfg.booking_type === "flight";
        const totalAmount = isFlight
          ? Number(
              run.vars.selected_flight_price ??
                selectedOffer?.total_price ??
                rawFallbackAmount,
            ) || 0
          : (Number(run.vars.selected_tour_price ?? rawFallbackAmount) || 0) *
            Math.max(1, Number(run.vars.travelers ?? run.vars.passengers ?? 1) || 1);

        const currency = String(
          (isFlight
            ? run.vars.selected_flight_currency
            : run.vars.selected_tour_currency) || "INR",
        );

        const booking = await createTravelBooking(db, run.account_id, {
          booking_type: cfg.booking_type,
          source:
            isFlight && selectedOffer ? "live_api" : "whatsapp_flow",
          created_by: run.user_id,
          contact_id: run.contact_id,
          conversation_id: run.conversation_id,
          tour_package_id: !isFlight
            ? (run.vars.selected_tour_id as string | undefined) ?? null
            : null,
          origin: isFlight
            ? String(selectedOffer?.origin ?? run.vars.origin ?? "") || null
            : null,
          destination: isFlight
            ? String(selectedOffer?.destination ?? run.vars.destination ?? "") ||
              null
            : String(
                run.vars.selected_tour_destination ??
                  run.vars.destination ??
                  "",
              ) || null,
          departure_date: isFlight
            ? String(run.vars.departure_date ?? "") || null
            : null,
          travel_start_date: !isFlight
            ? String(run.vars.travel_date ?? run.vars.departure_date ?? "") ||
              null
            : null,
          passengers_count: Math.max(
            1,
            Number(run.vars.passengers ?? 1) || 1,
          ),
          travelers_count: Math.max(
            1,
            Number(run.vars.travelers ?? run.vars.passengers ?? 1) || 1,
          ),
          flight_offer: selectedOffer ?? null,
          total_amount: totalAmount,
          currency,
          create_payment_link: cfg.create_payment_link !== false,
          create_deal: cfg.create_deal !== false,
          payment_connector_id: cfg.payment_connector_id,
          quoted_price:
            run.vars.quoted_price !== undefined
              ? Number(run.vars.quoted_price)
              : selectedOffer?.total_price ?? null,
          net_cost_price:
            run.vars.net_cost_price !== undefined
              ? Number(run.vars.net_cost_price)
              : selectedOffer?.net_price ?? null,
          negotiated_price:
            run.vars.negotiated_price !== undefined
              ? Number(run.vars.negotiated_price)
              : null,
          supplier_provider:
            (run.vars.supplier_provider as string | undefined) ||
            selectedOffer?.provider ||
            null,
          supplier_connector_id:
            (run.vars.supplier_connector_id as string | undefined) ||
            selectedOffer?.connector_id ||
            null,
        });

        let paymentInstructions = booking.payment_link_url
          ? `Pay securely here: ${booking.payment_link_url}`
          : "Offline quote — our travel agent will send your payment link shortly";
        if (booking.payment_provider === "bank_upi") {
          const payConn = await loadDefaultConnector(
            db,
            run.account_id,
            "payment_gateway",
            booking.payment_connector_id ?? undefined,
          );
          const pcfg = payConn?.config ?? {};
          const lines: string[] = [];
          if (typeof pcfg.upi_id === "string" && pcfg.upi_id.trim()) {
            lines.push(`UPI ID: ${pcfg.upi_id.trim()}`);
          }
          if (booking.payment_link_url?.startsWith("upi://")) {
            lines.push(`UPI Pay Link: ${booking.payment_link_url}`);
          }
          if (
            typeof pcfg.account_number === "string" &&
            pcfg.account_number.trim() &&
            typeof pcfg.ifsc_code === "string" &&
            pcfg.ifsc_code.trim()
          ) {
            lines.push(
              `Bank A/C: ${pcfg.account_number.trim()} | IFSC: ${pcfg.ifsc_code.trim()}${typeof pcfg.bank_name === "string" && pcfg.bank_name.trim() ? ` (${pcfg.bank_name.trim()})` : ""}`,
            );
          }
          lines.push(
            "After paying, please send your payment screenshot here on WhatsApp for manual verification.",
          );
          paymentInstructions = lines.join("\n");
        }

        await persistRunVars(db, run, {
          booking_id: booking.id,
          booking_ref: booking.booking_ref,
          booking_total: String(booking.total_amount),
          booking_currency: booking.currency,
          payment_link_url:
            booking.payment_link_url ||
            "Offline quote — our travel agent will send your payment link shortly",
          payment_instructions: paymentInstructions,
          payment_status: booking.payment_status,
        });
        await logEvent(db, run.id, "node_entered", node.node_key, {
          node_type: "create_payment_booking",
          booking_id: booking.id,
          booking_ref: booking.booking_ref,
          has_payment_link: Boolean(booking.payment_link_url),
        });
      } catch (err) {
        await logEvent(db, run.id, "error", node.node_key, {
          reason: "create_payment_booking_failed",
          detail: err instanceof Error ? err.message : String(err),
        });
        await endRun(db, run.id, "failed", "create_payment_booking_failed");
        return { outcome: "completed" };
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_product") {
      const cfg = node.config as unknown as SendProductNodeConfig;
      try {
        const creds = await loadAccountMetaCredentials(db, run.account_id);
        const { data: cRow } = await db
          .from("contacts")
          .select("phone, wa_user_id")
          .eq("id", run.contact_id!)
          .maybeSingle();
        const resolved = resolveContactSendTarget(cRow);
        const { data: cs } = await db
          .from("commerce_settings")
          .select("meta_catalog_id")
          .eq("account_id", run.account_id)
          .maybeSingle();
        const catalogId = cfg.catalog_id || (cs?.meta_catalog_id as string | undefined) || "";
        if (catalogId && resolved?.target) {
          await sendProductMessage({
            phoneNumberId: creds.phoneNumberId,
            accessToken: creds.accessToken,
            to: resolved.target,
            catalogId,
            productRetailerId: interpolateVars(cfg.product_retailer_id || "", run.vars),
            bodyText: cfg.body_text ? interpolateVars(cfg.body_text, run.vars) : undefined,
            footerText: cfg.footer_text ? interpolateVars(cfg.footer_text, run.vars) : undefined,
          });
        }
      } catch (err) {
        console.warn("[flows] send_product failed:", err);
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_catalog") {
      const cfg = node.config as unknown as SendCatalogNodeConfig;
      try {
        const creds = await loadAccountMetaCredentials(db, run.account_id);
        const { data: cRow } = await db
          .from("contacts")
          .select("phone, wa_user_id")
          .eq("id", run.contact_id!)
          .maybeSingle();
        const resolved = resolveContactSendTarget(cRow);
        const { data: cs } = await db
          .from("commerce_settings")
          .select("meta_catalog_id")
          .eq("account_id", run.account_id)
          .maybeSingle();
        const catalogId = cfg.catalog_id || (cs?.meta_catalog_id as string | undefined) || "";
        if (catalogId && resolved?.target && (cfg.product_retailer_ids?.length ?? 0) > 0) {
          await sendProductListMessage({
            phoneNumberId: creds.phoneNumberId,
            accessToken: creds.accessToken,
            to: resolved.target,
            catalogId,
            headerText: interpolateVars(cfg.header_text || "Catalog", run.vars),
            bodyText: interpolateVars(cfg.body_text || "Explore our products:", run.vars),
            footerText: cfg.footer_text ? interpolateVars(cfg.footer_text, run.vars) : undefined,
            sections: [
              {
                title: cfg.section_title || "Featured Products",
                productRetailerIds: cfg.product_retailer_ids,
              },
            ],
          });
        }
      } catch (err) {
        console.warn("[flows] send_catalog failed:", err);
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_wa_form") {
      const cfg = node.config as unknown as SendWaFormNodeConfig;
      try {
        const { data: form } = await db
          .from("wa_forms")
          .select("*")
          .eq("id", cfg.form_id)
          .eq("account_id", run.account_id)
          .maybeSingle();
        if (form?.meta_flow_id) {
          const creds = await loadAccountMetaCredentials(db, run.account_id);
          const { data: cRow } = await db
            .from("contacts")
            .select("phone, wa_user_id")
            .eq("id", run.contact_id!)
            .maybeSingle();
          const resolved = resolveContactSendTarget(cRow);
          if (resolved?.target) {
            await sendWhatsAppFlowMessage({
              phoneNumberId: creds.phoneNumberId,
              accessToken: creds.accessToken,
              to: resolved.target,
              metaFlowId: String(form.meta_flow_id),
              flowCta: cfg.cta_label || String(form.submit_label || "Open Form"),
              bodyText: String(form.intro_text || "Please fill out this form:"),
            });
          }
        } else if (form) {
          await engineSendText({
            accountId: run.account_id,
            userId: run.user_id,
            conversationId: run.conversation_id!,
            contactId: run.contact_id!,
            text: `${form.intro_text || form.name}\n\n(Submit via interactive form: ${form.name})`,
          });
        }
      } catch (err) {
        console.warn("[flows] send_wa_form failed:", err);
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "send_payment_link") {
      const cfg = node.config as unknown as SendPaymentLinkFlowNodeConfig;
      const amt = cfg.amount_var ? Number(run.vars[cfg.amount_var] ?? cfg.amount_inr ?? 0) : Number(cfg.amount_inr ?? 0);
      await engineSendText({
        accountId: run.account_id,
        userId: run.user_id,
        conversationId: run.conversation_id!,
        contactId: run.contact_id!,
        text: `Payment request (${(cfg.provider || "upi").toUpperCase()}): ₹${amt.toFixed(2)}${cfg.description ? ` — ${interpolateVars(cfg.description, run.vars)}` : ""}`,
      }).catch(() => {});
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "webhook_trigger") {
      const cfg = node.config as unknown as WebhookTriggerNodeConfig;
      if (cfg.url && (await isDeliverableUrl(cfg.url))) {
        await fetch(cfg.url, {
          method: cfg.method || "POST",
          headers: {
            "Content-Type": "application/json",
            ...(cfg.secret ? { "X-Webhook-Secret": cfg.secret } : {}),
          },
          body: JSON.stringify({
            flow_id: run.flow_id,
            run_id: run.id,
            contact_id: run.contact_id,
            vars: run.vars,
          }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => {});
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "calculate_values") {
      const cfg = node.config as unknown as CalculateValuesNodeConfig;
      if (cfg.target_var) {
        const expr = interpolateVars(cfg.expression || "0", run.vars).replace(/[^0-9+\-*/().\s]/g, "");
        try {
          const val = Function(`"use strict"; return (${expr || "0"});`)();
          if (typeof val === "number" && Number.isFinite(val)) {
            run.vars = { ...run.vars, [cfg.target_var]: Math.round(val * 100) / 100 };
            await db.from("flow_runs").update({ vars: run.vars }).eq("id", run.id);
          }
        } catch {
          // ignore malformed math expression safely
        }
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "clear_variable") {
      const cfg = node.config as unknown as ClearVariableNodeConfig;
      if (cfg.var_key && cfg.var_key in run.vars) {
        const nextVars = { ...run.vars };
        delete nextVars[cfg.var_key];
        run.vars = nextVars;
        await db.from("flow_runs").update({ vars: nextVars }).eq("id", run.id);
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "confirm_cod_order" || node.node_type === "cancel_cod_order") {
      const cfg = node.config as unknown as CodOrderActionNodeConfig;
      const isConfirm = node.node_type === "confirm_cod_order";
      const orderId = cfg.order_id_var ? String(run.vars[cfg.order_id_var] ?? "") : "";
      const query = db
        .from("commerce_orders")
        .update({
          order_status: isConfirm ? "confirmed" : "cancelled",
          payment_status: isConfirm ? "cod_confirmed" : "failed",
        })
        .eq("account_id", run.account_id);
      if (orderId) {
        await query.eq("id", orderId);
      } else if (run.contact_id) {
        const { data: latest } = await db
          .from("commerce_orders")
          .select("id")
          .eq("account_id", run.account_id)
          .eq("contact_id", run.contact_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (latest?.id) {
          await db
            .from("commerce_orders")
            .update({
              order_status: isConfirm ? "confirmed" : "cancelled",
              payment_status: isConfirm ? "cod_confirmed" : "failed",
            })
            .eq("id", latest.id);
        }
      }
      if (cfg.confirmation_text) {
        await engineSendText({
          accountId: run.account_id,
          userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          text: interpolateVars(cfg.confirmation_text, run.vars),
        }).catch(() => {});
      }
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "pass_conversion_event") {
      const cfg = node.config as unknown as PassConversionEventNodeConfig;
      await trackCustomEvent({
        admin: db,
        accountId: run.account_id,
        contactId: run.contact_id,
        eventKey: cfg.event_key || "conversion",
        payload: {
          flow_id: run.flow_id,
          value: cfg.value_var ? run.vars[cfg.value_var] : undefined,
        },
        source: "flow_node",
      }).catch(() => {});
      currentKey = cfg.next_node_key;
      continue;
    }
    if (node.node_type === "handoff") {
      await executeHandoff(db, run, node);
      return { outcome: "handed_off" };
    }
    if (node.node_type === "end") {
      await logEvent(db, run.id, "completed", node.node_key);
      await endRun(db, run.id, "completed", "end_node");
      return { outcome: "completed" };
    }
    // Unknown node type — shouldn't happen given the CHECK constraint.
    await logEvent(db, run.id, "error", node.node_key, {
      reason: `unknown_node_type:${node.node_type}`,
    });
    await endRun(db, run.id, "failed", "unknown_node_type");
    return { outcome: "completed" };
  }
  // Safety break — log + fail.
  await logEvent(db, run.id, "error", currentKey, {
    reason: "advance_loop_safety_break",
  });
  await endRun(db, run.id, "failed", "advance_loop_overflow");
  return { outcome: "completed" };
}

/**
 * Optimistic UPDATE — only advance current_node_key when it matches
 * the value we read at the top of dispatch. If another webhook beat
 * us, the row's pointer has already moved and our UPDATE returns
 * zero rows; we treat that as a no-op and let the other run continue.
 */
async function advanceCurrentNodeKey(
  db: AdminClient,
  runId: string,
  expectedOldKey: string | null,
  newKey: string,
): Promise<boolean> {
  // PostgREST: when expectedOldKey is null we can't `.eq` (would match
  // any row); use `.is('current_node_key', null)` instead.
  let q = db
    .from("flow_runs")
    .update({
      current_node_key: newKey,
      last_advanced_at: new Date().toISOString(),
    })
    .eq("id", runId)
    .eq("status", "active");
  if (expectedOldKey === null) {
    q = q.is("current_node_key", null);
  } else {
    q = q.eq("current_node_key", expectedOldKey);
  }
  const { data, error } = await q.select("id");
  if (error) {
    console.error("[flows] advanceCurrentNodeKey error:", error.message);
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

async function claimReplyTransition(
  db: AdminClient,
  run: FlowRunRow,
  nextNodeKey: string,
  extra: Record<string, unknown> = {},
): Promise<boolean> {
  const fromKey = run.current_node_key;
  if (fromKey === null) return false;
  const nextSeq = (run.transition_seq ?? 0) + 1;
  const { data, error } = await db
    .from("flow_runs")
    .update({
      ...extra,
      current_node_key: nextNodeKey,
      transition_seq: nextSeq,
      reprompt_count: 0,
      last_advanced_at: new Date().toISOString(),
    })
    .eq("id", run.id)
    .eq("status", "active")
    .eq("current_node_key", fromKey)
    .eq("transition_seq", run.transition_seq ?? 0)
    .select("id");
  if (error) {
    console.error("[flows] claimReplyTransition error:", error.message);
    return false;
  }
  if (!Array.isArray(data) || data.length !== 1) return false;
  run.current_node_key = nextNodeKey;
  run.transition_seq = nextSeq;
  run.reprompt_count = 0;
  return true;
}

async function closeActiveRun(
  db: AdminClient,
  run: FlowRunRow,
  closure: ActiveRunClosure,
  now: Date,
): Promise<void> {
  if (closure.kind === "timeout") {
    await markRunTimedOut(db, run.id, closure.check, "timed_out_on_reply", now);
    return;
  }
  await endRun(
    db,
    run.id,
    closure.kind === "cancel" ? "cancelled" : "failed",
    closure.reason,
  );
}

// ============================================================
// Public entry point — the webhook calls this on every inbound.
// ============================================================

export async function dispatchInboundToFlows(
  input: DispatchInboundInput & { isFirstInboundMessage: boolean },
): Promise<DispatchInboundResult> {
  const db = supabaseAdmin();
  let ownedRunId: string | null = null;
  try {
    const activeRun = await loadActiveRunForContact(
      db,
      input.accountId,
      input.contactId,
    );

    // Idempotency — only matters if there's already a run for this
    // contact. For new runs, the partial unique index catches duplicate
    // starts at INSERT time.
    if (activeRun) {
      ownedRunId = activeRun.id;
      const dupe = await isDuplicateInbound(
        db,
        input.accountId,
        input.contactId,
        input.message.meta_message_id,
      );
      if (dupe) {
        return {
          consumed: true,
          flow_run_id: activeRun.id,
          outcome: "duplicate_inbound_ignored",
        };
      }
      // One SELECT for the whole flow's nodes — advance loop is now
      // in-memory. See loadAllNodes.
      const [runFlow, nodes] = await Promise.all([
        loadFlow(db, activeRun.flow_id),
        loadAllNodes(db, activeRun.flow_id),
      ]);
      const now = new Date();
      const closure = closureForActiveRun({
        run: activeRun,
        flow: runFlow,
        nodeKeys: nodes,
        now,
      });
      if (!closure) {
        return handleReplyForActiveRun(
          db,
          activeRun,
          runFlow!,
          input.message,
          nodes,
        );
      }
      await closeActiveRun(db, activeRun, closure, now);
      ownedRunId = null;
    }

    // No active run → look for a flow whose entry trigger matches.
    const flow = await findEntryFlow(
      db,
      input.accountId,
      input.message,
      input.isFirstInboundMessage,
      input.ctwaSourceId,
    );
    if (!flow || !flow.entry_node_id) {
      return { consumed: false, outcome: "no_match" };
    }
    const nodes = await loadAllNodes(db, flow.id);
    return startNewRun(db, flow, input, nodes);
  } catch (err) {
    console.error(
      "[flows] dispatchInboundToFlows threw:",
      err instanceof Error ? err.message : err,
    );
    if (ownedRunId) {
      return { consumed: true, flow_run_id: ownedRunId, outcome: "run_error" };
    }
    return { consumed: false, outcome: "no_match" };
  }
}

async function handleReplyForActiveRun(
  db: AdminClient,
  run: FlowRunRow,
  flow: FlowRow,
  message: ParsedInbound,
  nodes: Map<string, FlowNodeRow>,
): Promise<DispatchInboundResult> {
  // Note: we intentionally do NOT persist the raw customer text. A
  // `collect_input` prompt that asks "what's your card number?" would
  // otherwise leave the PAN sitting in flow_run_events.payload forever,
  // visible to anyone with access to the runs viewer or the events
  // table. Length is enough for "did they actually reply?" debugging;
  // for the captured value itself, the `node_entered` event already
  // records `captured_key` + `captured_length` after the var is stored.
  await logEvent(db, run.id, "reply_received", run.current_node_key, {
    meta_message_id: message.meta_message_id,
    reply_kind: message.kind,
    reply_id: message.kind === "interactive_reply" ? message.reply_id : null,
    text_length: message.kind === "text" ? message.text.length : null,
  });

  const currentNode = nodes.get(run.current_node_key!)!;

  // Two ways a reply can advance:
  //   1. Interactive button/list tap on a send_buttons/send_list node.
  //   2. Text reply on a collect_input node — capture into vars.
  //
  // Everything else falls through to the fallback policy below.
  let matched: string | null = null;
  if (
    message.kind === "interactive_reply" &&
    (currentNode.node_type === "send_buttons" ||
      currentNode.node_type === "send_list")
  ) {
    matched = matchReplyId(currentNode, message.reply_id);
  } else if (
    message.kind === "interactive_reply" &&
    currentNode.node_type === "flight_search"
  ) {
    const cfg = currentNode.config as unknown as FlightSearchNodeConfig;
    if (message.reply_id === "flight_offline" && cfg.offline_next_node_key) {
      const newVars = { ...run.vars, booking_mode: "offline" };
      if (
        !(await claimReplyTransition(db, run, cfg.offline_next_node_key, {
          vars: newVars,
        }))
      ) {
        return lostReplyRace(db, run, currentNode.node_key);
      }
      run.vars = newVars;
      const outcome = await advanceFromNodeKey(
        db,
        run,
        cfg.offline_next_node_key,
        nodes,
      );
      return { consumed: true, flow_run_id: run.id, outcome: outcome.outcome };
    }
    const flightIdxMatch = message.reply_id.match(/^flight_(\d+)$/);
    const offers = Array.isArray(run.vars.flight_search_offers)
      ? (run.vars.flight_search_offers as FlightOfferSummary[])
      : [];
    const chosen = flightIdxMatch
      ? offers[Number(flightIdxMatch[1])]
      : undefined;
    if (chosen && cfg.next_node_key) {
      const newVars = {
        ...run.vars,
        booking_mode: "live_api",
        selected_flight_offer: chosen,
        selected_flight_summary: `${chosen.airline} ${chosen.flight_number} (${chosen.origin} → ${chosen.destination})`,
        selected_flight_price: chosen.total_price,
        selected_flight_currency: chosen.currency,
      };
      if (
        !(await claimReplyTransition(db, run, cfg.next_node_key, {
          vars: newVars,
        }))
      ) {
        return lostReplyRace(db, run, currentNode.node_key);
      }
      run.vars = newVars;
      const outcome = await advanceFromNodeKey(
        db,
        run,
        cfg.next_node_key,
        nodes,
      );
      return { consumed: true, flow_run_id: run.id, outcome: outcome.outcome };
    }
  } else if (
    message.kind === "interactive_reply" &&
    currentNode.node_type === "tour_catalog"
  ) {
    const cfg = currentNode.config as unknown as TourCatalogNodeConfig;
    const tourIdxMatch = message.reply_id.match(/^tour_(\d+)$/);
    const items = Array.isArray(run.vars.tour_catalog_items)
      ? (run.vars.tour_catalog_items as Array<{
          id: string;
          title: string;
          destination: string;
          duration_days: number;
          duration_nights: number;
          price_amount: number;
          currency: string;
        }>)
      : [];
    const chosen = tourIdxMatch ? items[Number(tourIdxMatch[1])] : undefined;
    if (chosen && cfg.next_node_key) {
      const newVars = {
        ...run.vars,
        selected_tour_id: chosen.id,
        selected_tour_title: chosen.title,
        selected_tour_destination: chosen.destination,
        selected_tour_duration: `${chosen.duration_days}D/${chosen.duration_nights}N`,
        selected_tour_price: chosen.price_amount,
        selected_tour_currency: chosen.currency,
      };
      if (
        !(await claimReplyTransition(db, run, cfg.next_node_key, {
          vars: newVars,
        }))
      ) {
        return lostReplyRace(db, run, currentNode.node_key);
      }
      run.vars = newVars;
      const outcome = await advanceFromNodeKey(
        db,
        run,
        cfg.next_node_key,
        nodes,
      );
      return { consumed: true, flow_run_id: run.id, outcome: outcome.outcome };
    }
  } else if (
    message.kind === "text" &&
    currentNode.node_type === "collect_input"
  ) {
    const cfg = currentNode.config as unknown as CollectInputNodeConfig;
    const captured = message.text.trim();
    if (captured.length > 0 && cfg.var_key && cfg.next_node_key) {
      const newVars = { ...run.vars, [cfg.var_key]: captured };
      if (!(await claimReplyTransition(db, run, cfg.next_node_key, { vars: newVars }))) {
        return lostReplyRace(db, run, currentNode.node_key);
      }
      run.vars = newVars;
      await logEvent(db, run.id, "node_entered", currentNode.node_key, {
        captured_key: cfg.var_key,
        captured_length: captured.length,
      });
      const outcome = await advanceFromNodeKey(db, run, cfg.next_node_key, nodes);
      return { consumed: true, flow_run_id: run.id, outcome: outcome.outcome };
    }
  }

  if (matched) {
    if (!(await claimReplyTransition(db, run, matched))) {
      return lostReplyRace(db, run, currentNode.node_key);
    }
    const outcome = await advanceFromNodeKey(db, run, matched, nodes);
    return {
      consumed: true,
      flow_run_id: run.id,
      outcome: outcome.outcome,
    };
  }

  // No match → fallback. Apply the policy.
  const policy = resolveFallbackPolicy(flow.fallback_policy);
  const newReprompts = run.reprompt_count + 1;
  const action = decideFallback({ policy, reprompt_count: newReprompts });
  if (action.type === "ignore") {
    await logEvent(db, run.id, "fallback_fired", run.current_node_key, {
      action: action.type,
      reprompt_count: newReprompts,
    });
    // Don't consume — let automations have a shot at it.
    return { consumed: false, flow_run_id: run.id, outcome: "no_match" };
  }

  const fallbackClaim: Record<string, unknown> =
    action.type === "reprompt"
      ? { reprompt_count: newReprompts }
      : {
          reprompt_count: newReprompts,
          status: action.type === "handoff" ? "handed_off" : "completed",
          ended_at: new Date().toISOString(),
          end_reason:
            action.type === "handoff"
              ? "fallback_exhausted"
              : "fallback_exhausted_end",
        };
  if (!(await claimFallbackTransition(db, run, fallbackClaim))) {
    return lostReplyRace(db, run, currentNode.node_key);
  }
  await logEvent(db, run.id, "fallback_fired", currentNode.node_key, {
    action: action.type,
    reprompt_count: newReprompts,
  });
  if (action.type === "reprompt") {
    // Re-send the same prompt. Same node, no current_node_key change.
    // The interactive helpers interpolate run.vars themselves, so a
    // reprompt renders the same text the original prompt did. A send
    // failure here is logged but does not end the run — the customer
    // still has the original prompt on screen and can retry.
    try {
      if (currentNode.node_type === "send_buttons") {
        await sendButtonsAndSuspend(db, run, currentNode);
      } else if (currentNode.node_type === "send_list") {
        await sendListAndSuspend(db, run, currentNode);
      } else if (currentNode.node_type === "flight_search") {
        const cfg = currentNode.config as unknown as FlightSearchNodeConfig;
        const offers = Array.isArray(run.vars.flight_search_offers)
          ? (run.vars.flight_search_offers as FlightOfferSummary[])
          : [];
        await sendFlightListPrompt(db, run, currentNode, offers, cfg);
      } else if (currentNode.node_type === "tour_catalog") {
        const cfg = currentNode.config as unknown as TourCatalogNodeConfig;
        const items = Array.isArray(run.vars.tour_catalog_items)
          ? (run.vars.tour_catalog_items as TourPackage[])
          : [];
        await sendTourCatalogPrompt(db, run, currentNode, items, cfg);
      } else if (currentNode.node_type === "collect_input") {
        // Customer typed something we couldn't accept (empty after trim,
        // or var_key missing — rare). Re-send the prompt so they try again.
        const cfg = currentNode.config as unknown as CollectInputNodeConfig;
        await engineSendText({
          accountId: run.account_id,
          userId: run.user_id,
          conversationId: run.conversation_id!,
          contactId: run.contact_id!,
          text: interpolateVars(cfg.prompt_text, run.vars),
        });
      }
    } catch (err) {
      await logEvent(db, run.id, "error", currentNode.node_key, {
        reason: "reprompt_send_failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    return { consumed: true, flow_run_id: run.id, outcome: "fallback_fired" };
  }
  if (action.type === "handoff") {
    if (run.conversation_id) {
      await db
        .from("conversations")
        .update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("id", run.conversation_id);
    }
    await logEvent(db, run.id, "handoff", run.current_node_key, {
      reason: "fallback_exhausted",
    });
    return { consumed: true, flow_run_id: run.id, outcome: "handed_off" };
  }
  return { consumed: true, flow_run_id: run.id, outcome: "completed" };
}

async function claimFallbackTransition(
  db: AdminClient,
  run: FlowRunRow,
  update: Record<string, unknown>,
): Promise<boolean> {
  const fromKey = run.current_node_key;
  if (fromKey === null) return false;
  const nextSeq = (run.transition_seq ?? 0) + 1;
  const { data, error } = await db
    .from("flow_runs")
    .update({ ...update, transition_seq: nextSeq })
    .eq("id", run.id)
    .eq("status", "active")
    .eq("current_node_key", fromKey)
    .eq("transition_seq", run.transition_seq ?? 0)
    .select("id");
  if (error) {
    console.error("[flows] claimFallbackTransition error:", error.message);
    return false;
  }
  if (!Array.isArray(data) || data.length !== 1) return false;
  run.transition_seq = nextSeq;
  run.reprompt_count = update.reprompt_count as number;
  return true;
}

async function lostReplyRace(
  db: AdminClient,
  run: FlowRunRow,
  nodeKey: string,
): Promise<DispatchInboundResult> {
  await logEvent(db, run.id, "error", nodeKey, {
    reason: "lost_race_during_reply",
  });
  return {
    consumed: true,
    flow_run_id: run.id,
    outcome: "duplicate_inbound_ignored",
  };
}

async function startNewRun(
  db: AdminClient,
  flow: FlowRow,
  input: DispatchInboundInput,
  nodes: Map<string, FlowNodeRow>,
): Promise<DispatchInboundResult> {
  // INSERT — partial unique index `idx_one_active_run_per_contact`
  // catches concurrent inserts with 23505. We catch and return as
  // consumed:true (the parallel webhook handles it).
  const { data: inserted, error: insErr } = await db
    .from("flow_runs")
    .insert({
      flow_id: flow.id,
      // Tenancy: NOT NULL post-017. The partial unique index
      // `idx_one_active_run_per_contact` is over (account_id,
      // contact_id) WHERE status='active', so two accounts sharing
      // a contact phone number each run their own flows independently.
      account_id: flow.account_id,
      // Audit: preserves the flow's author on the run row for log
      // attribution.
      user_id: flow.user_id,
      contact_id: input.contactId,
      conversation_id: input.conversationId,
      status: "active",
      current_node_key: flow.entry_node_id,
    })
    .select("*")
    .maybeSingle();
  if (insErr) {
    // 23505 = unique_violation → another webhook is starting the run.
    const msg = insErr.message ?? "";
    if (msg.includes("23505") || msg.includes("duplicate key")) {
      return { consumed: true, outcome: "duplicate_inbound_ignored" };
    }
    console.error("[flows] startNewRun insert error:", insErr.message);
    return { consumed: false, outcome: "no_match" };
  }
  const run = inserted as FlowRunRow;
  await logEvent(db, run.id, "started", flow.entry_node_id, {
    flow_id: flow.id,
    trigger_type: flow.trigger_type,
    meta_message_id: input.message.meta_message_id,
  });
  // Bump the flow's execution counter — used by the builder UI to
  // surface "X runs since activation" on the flow card.
  //
  // Atomic RPC (migration 012) rather than read-modify-write: two
  // concurrent webhooks starting runs for different contacts on the
  // same flow would otherwise both read N and both write N+1, losing
  // a count. Mirrors the automations engine's use of
  // `increment_automation_execution_count` (migration 007).
  const { error: incErr } = await db.rpc("increment_flow_execution_count", {
    p_flow_id: flow.id,
  });
  if (incErr) {
    // Non-fatal — the run itself succeeded; only the counter is off.
    console.error("[flows] execution_count rpc error:", incErr.message);
  }

  // Run the advance loop starting from the entry node.
  const outcome = await advanceFromNodeKey(db, run, flow.entry_node_id!, nodes);
  return {
    consumed: true,
    flow_run_id: run.id,
    outcome: outcome.outcome === "advanced" ? "started" : outcome.outcome,
  };
}

/**
 * PRO Feature: Resume due `delay` nodes (`resume_at <= now`) and fire
 * per-node `timeout_at <= now` branches inside `/api/flows/cron`.
 */
export async function resumeScheduledFlowRuns(
  db: AdminClient,
  now: Date = new Date(),
): Promise<{ resumed: number; nodeTimedOut: number }> {
  const nowIso = now.toISOString();
  let resumed = 0;
  let nodeTimedOut = 0;

  const { data: dueDelays } = await db
    .from("flow_runs")
    .select("*")
    .eq("status", "active")
    .not("resume_at", "is", null)
    .lte("resume_at", nowIso)
    .limit(100);

  for (const run of (dueDelays ?? []) as (FlowRunRow & {
    pending_next_node_key?: string | null;
  })[]) {
    const nextKey = run.pending_next_node_key;
    await db
      .from("flow_runs")
      .update({
        resume_at: null,
        pending_next_node_key: null,
        last_advanced_at: nowIso,
      })
      .eq("id", run.id);
    if (!nextKey) continue;
    try {
      const nodes = await loadAllNodes(db, run.flow_id);
      await advanceFromNodeKey(db, run, nextKey, nodes);
      resumed += 1;
    } catch (err) {
      console.warn("[flows-cron] delay resume failed:", err);
    }
  }

  const { data: dueNodeTimeouts } = await db
    .from("flow_runs")
    .select("*")
    .eq("status", "active")
    .not("timeout_at", "is", null)
    .lte("timeout_at", nowIso)
    .limit(100);

  for (const run of (dueNodeTimeouts ?? []) as (FlowRunRow & {
    timeout_next_node_key?: string | null;
  })[]) {
    const nextKey = run.timeout_next_node_key;
    await db
      .from("flow_runs")
      .update({
        timeout_at: null,
        timeout_next_node_key: null,
        last_advanced_at: nowIso,
      })
      .eq("id", run.id);
    if (!nextKey) continue;
    try {
      const nodes = await loadAllNodes(db, run.flow_id);
      await advanceFromNodeKey(db, run, nextKey, nodes);
      nodeTimedOut += 1;
    } catch (err) {
      console.warn("[flows-cron] node timeout advance failed:", err);
    }
  }

  return { resumed, nodeTimedOut };
}
