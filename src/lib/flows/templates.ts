/**
 * Starter flow templates.
 *
 * Three pre-canned flows users can clone with one click instead of
 * building from scratch. Each template is a plain JS object describing
 * the same shape `/api/flows` PUT accepts — name, trigger config,
 * entry_node_id, fallback_policy, nodes[] — keyed by a stable
 * `slug`.
 *
 * The clone path (`/api/flows` POST with `template_slug`) creates a
 * NEW flow_row + flow_nodes rows for the user. `node_key`s are kept
 * verbatim (they're stable strings, not UUIDs, so cloning never
 * needs to rewrite edge references).
 *
 * Choosing a single static module over a DB-backed gallery for v1
 * because: (a) the set is small and changes with code releases, not
 * data; (b) keeps templates portable across self-hosted instances
 * without migrations; (c) editing in source is the lowest-friction
 * way to add the next template.
 */

import type {
  CollectInputNodeConfig,
  ConditionNodeConfig,
  CreatePaymentBookingNodeConfig,
  FlightSearchNodeConfig,
  HandoffNodeConfig,
  KeywordTriggerConfig,
  NegotiateFareNodeConfig,
  SendButtonsNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
  StartNodeConfig,
  TourCatalogNodeConfig,
} from "./types";
import { getT } from "@/lib/i18n/translate";

export type FlowTemplateNodeType =
  | "start"
  | "send_message"
  | "send_buttons"
  | "send_list"
  | "collect_input"
  | "condition"
  | "set_tag"
  | "flight_search"
  | "negotiate_fare"
  | "tour_catalog"
  | "create_payment_booking"
  | "handoff"
  | "end";

export interface FlowTemplateNode {
  node_key: string;
  node_type: FlowTemplateNodeType;
  config:
    | StartNodeConfig
    | SendMessageNodeConfig
    | SendButtonsNodeConfig
    | SendListNodeConfig
    | CollectInputNodeConfig
    | ConditionNodeConfig
    | FlightSearchNodeConfig
    | NegotiateFareNodeConfig
    | TourCatalogNodeConfig
    | CreatePaymentBookingNodeConfig
    | HandoffNodeConfig
    | Record<string, unknown>;
}

export interface FlowTemplate {
  slug: string;
  name: string;
  description: string;
  /** Used by the gallery to surface a relevant icon. lucide-react name. */
  icon: "MessageSquare" | "HelpCircle" | "UserPlus" | "Plane" | "Compass";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: KeywordTriggerConfig | Record<string, unknown>;
  entry_node_id: string;
  nodes: FlowTemplateNode[];
}

const t = getT("StarterFlows");

/** Comma-separated keyword list from the catalogue → trimmed array. */
function keywords(key: string): string[] {
  return t(key)
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

// ============================================================
// 1. Welcome menu — the example from the owner's brief
// ============================================================
const WELCOME_MENU: FlowTemplate = {
  slug: "welcome_menu",
  name: t("welcome_menu.name"),
  description: t("welcome_menu.description"),
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: { keywords: keywords("welcome_menu.keywords"), match_type: "contains" },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "welcome" },
    },
    {
      node_key: "welcome",
      node_type: "send_buttons",
      config: {
        text: t("welcome_menu.text"),
        footer_text: t("welcome_menu.footer"),
        buttons: [
          {
            reply_id: "existing",
            title: t("welcome_menu.existingButton"),
            next_node_key: "existing_handoff",
          },
          {
            reply_id: "new",
            title: t("welcome_menu.newButton"),
            next_node_key: "new_handoff",
          },
        ],
      } as SendButtonsNodeConfig,
    },
    {
      node_key: "existing_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.existingNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "new_handoff",
      node_type: "handoff",
      config: {
        note: t("welcome_menu.newNote"),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 2. FAQ bot — list-message answers, fully automated
// ============================================================
const FAQ_BOT: FlowTemplate = {
  slug: "faq_bot",
  name: t("faq_bot.name"),
  description: t("faq_bot.description"),
  icon: "HelpCircle",
  trigger_type: "keyword",
  trigger_config: {
    keywords: keywords("faq_bot.keywords"),
    match_type: "contains",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "topics" },
    },
    {
      node_key: "topics",
      node_type: "send_list",
      config: {
        text: t("faq_bot.text"),
        button_label: t("faq_bot.buttonLabel"),
        sections: [
          {
            title: t("faq_bot.commonSection"),
            rows: [
              {
                reply_id: "hours",
                title: t("faq_bot.hoursRow"),
                next_node_key: "answer_hours",
              },
              {
                reply_id: "pricing",
                title: t("faq_bot.pricingRow"),
                next_node_key: "answer_pricing",
              },
              {
                reply_id: "refunds",
                title: t("faq_bot.refundsRow"),
                next_node_key: "answer_refunds",
              },
            ],
          },
          {
            title: t("faq_bot.otherSection"),
            rows: [
              {
                reply_id: "human",
                title: t("faq_bot.humanRow"),
                next_node_key: "human_handoff",
              },
            ],
          },
        ],
      } as SendListNodeConfig,
    },
    {
      node_key: "answer_hours",
      node_type: "send_message",
      config: {
        text: t("faq_bot.hoursAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_pricing",
      node_type: "send_message",
      config: {
        text: t("faq_bot.pricingAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "answer_refunds",
      node_type: "send_message",
      config: {
        text: t("faq_bot.refundsAnswer"),
        next_node_key: "end",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "human_handoff",
      node_type: "handoff",
      config: {
        note: t("faq_bot.humanNote"),
      } as HandoffNodeConfig,
    },
    {
      node_key: "end",
      node_type: "end",
      config: {},
    },
  ],
};

// ============================================================
// 3. Lead capture — collect_input chain, ends in a handoff
// ============================================================
const LEAD_CAPTURE: FlowTemplate = {
  slug: "lead_capture",
  name: t("lead_capture.name"),
  description: t("lead_capture.description"),
  icon: "UserPlus",
  trigger_type: "first_inbound_message",
  trigger_config: {},
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "intro" },
    },
    {
      node_key: "intro",
      node_type: "send_message",
      config: {
        text: t("lead_capture.intro"),
        next_node_key: "ask_name",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "ask_name",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askName"),
        var_key: "name",
        next_node_key: "ask_email",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_email",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askEmail", { name: "{{vars.name}}" }),
        var_key: "email",
        next_node_key: "ask_company",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_company",
      node_type: "collect_input",
      config: {
        prompt_text: t("lead_capture.askCompany"),
        var_key: "company",
        next_node_key: "handoff",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        note: t("lead_capture.handoffNote", {
          name: "{{vars.name}}",
          email: "{{vars.email}}",
          company: "{{vars.company}}",
        }),
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 4. Flight booking concierge (Live API + Offline quote -> Payment -> Manual ticketing)
// ============================================================
const FLIGHT_BOOKING_CONCIERGE: FlowTemplate = {
  slug: "flight_booking_concierge",
  name: t("flight_booking_concierge.name"),
  description: t("flight_booking_concierge.description"),
  icon: "Plane",
  trigger_type: "keyword",
  trigger_config: {
    keywords: keywords("flight_booking_concierge.keywords"),
    match_type: "contains",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "ask_origin" },
    },
    {
      node_key: "ask_origin",
      node_type: "collect_input",
      config: {
        prompt_text: t("flight_booking_concierge.askOrigin"),
        var_key: "origin",
        next_node_key: "ask_destination",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_destination",
      node_type: "collect_input",
      config: {
        prompt_text: t("flight_booking_concierge.askDestination"),
        var_key: "destination",
        next_node_key: "ask_date",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_date",
      node_type: "collect_input",
      config: {
        prompt_text: t("flight_booking_concierge.askDate"),
        var_key: "departure_date",
        next_node_key: "ask_passengers",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_passengers",
      node_type: "collect_input",
      config: {
        prompt_text: t("flight_booking_concierge.askPassengers"),
        var_key: "passengers",
        next_node_key: "search_flights",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "search_flights",
      node_type: "flight_search",
      config: {
        origin_var: "origin",
        destination_var: "destination",
        departure_date_var: "departure_date",
        passengers_var: "passengers",
        prompt_text: t("flight_booking_concierge.flightResultsPrompt"),
        button_label: t("flight_booking_concierge.flightButtonLabel"),
        offline_button_title: t("flight_booking_concierge.offlineButtonTitle"),
        next_node_key: "fare_choice",
        offline_next_node_key: "create_offline_booking",
      } as FlightSearchNodeConfig,
    },
    {
      node_key: "fare_choice",
      node_type: "send_buttons",
      config: {
        text: t("flight_booking_concierge.fareChoicePrompt"),
        buttons: [
          {
            reply_id: "book_quoted",
            title: t("flight_booking_concierge.bookQuotedButton"),
            next_node_key: "create_live_booking",
          },
          {
            reply_id: "negotiate_fare",
            title: t("flight_booking_concierge.negotiateButton"),
            next_node_key: "check_net_fare",
          },
        ],
      } as SendButtonsNodeConfig,
    },
    {
      node_key: "check_net_fare",
      node_type: "negotiate_fare",
      config: {
        departure_date_var: "departure_date",
        passengers_var: "passengers",
        next_node_key: "create_negotiated_booking",
        fallback_next_node_key: "create_live_booking",
      } as NegotiateFareNodeConfig,
    },
    {
      node_key: "create_negotiated_booking",
      node_type: "create_payment_booking",
      config: {
        booking_type: "flight",
        create_payment_link: true,
        create_deal: true,
        next_node_key: "send_negotiated_payment",
      } as CreatePaymentBookingNodeConfig,
    },
    {
      node_key: "send_negotiated_payment",
      node_type: "send_message",
      config: {
        text: t("flight_booking_concierge.negotiatedPaymentMessage"),
        next_node_key: "end_live",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "create_live_booking",
      node_type: "create_payment_booking",
      config: {
        booking_type: "flight",
        create_payment_link: true,
        create_deal: true,
        next_node_key: "send_payment_link",
      } as CreatePaymentBookingNodeConfig,
    },
    {
      node_key: "send_payment_link",
      node_type: "send_message",
      config: {
        text: t("flight_booking_concierge.paymentMessage"),
        next_node_key: "end_live",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "end_live",
      node_type: "end",
      config: {},
    },
    {
      node_key: "create_offline_booking",
      node_type: "create_payment_booking",
      config: {
        booking_type: "flight",
        create_payment_link: false,
        create_deal: true,
        next_node_key: "send_offline_ack",
      } as CreatePaymentBookingNodeConfig,
    },
    {
      node_key: "send_offline_ack",
      node_type: "send_message",
      config: {
        text: t("flight_booking_concierge.offlineAck"),
        next_node_key: "offline_handoff",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "offline_handoff",
      node_type: "handoff",
      config: {
        note: "Flight inquiry ({{vars.booking_ref}}): {{vars.origin}} -> {{vars.destination}} on {{vars.departure_date}} ({{vars.passengers}} pax)",
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// 5. Tour package concierge
// ============================================================
const TOUR_PACKAGE_CONCIERGE: FlowTemplate = {
  slug: "tour_package_concierge",
  name: t("tour_package_concierge.name"),
  description: t("tour_package_concierge.description"),
  icon: "Compass",
  trigger_type: "keyword",
  trigger_config: {
    keywords: keywords("tour_package_concierge.keywords"),
    match_type: "contains",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "browse_tours" },
    },
    {
      node_key: "browse_tours",
      node_type: "tour_catalog",
      config: {
        prompt_text: t("tour_package_concierge.catalogPrompt"),
        button_label: t("tour_package_concierge.catalogButton"),
        next_node_key: "ask_travel_date",
        empty_next_node_key: "no_tours_handoff",
      } as TourCatalogNodeConfig,
    },
    {
      node_key: "ask_travel_date",
      node_type: "collect_input",
      config: {
        prompt_text: t("tour_package_concierge.askTravelDate"),
        var_key: "travel_date",
        next_node_key: "ask_travelers",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "ask_travelers",
      node_type: "collect_input",
      config: {
        prompt_text: t("tour_package_concierge.askTravelers"),
        var_key: "travelers",
        next_node_key: "create_tour_booking",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "create_tour_booking",
      node_type: "create_payment_booking",
      config: {
        booking_type: "tour",
        create_payment_link: true,
        create_deal: true,
        next_node_key: "send_tour_payment",
      } as CreatePaymentBookingNodeConfig,
    },
    {
      node_key: "send_tour_payment",
      node_type: "send_message",
      config: {
        text: t("tour_package_concierge.paymentMessage"),
        next_node_key: "end_tour",
      } as SendMessageNodeConfig,
    },
    {
      node_key: "end_tour",
      node_type: "end",
      config: {},
    },
    {
      node_key: "no_tours_handoff",
      node_type: "handoff",
      config: {
        note: "Custom tour package inquiry",
      } as HandoffNodeConfig,
    },
  ],
};

// ============================================================
// Registry
// ============================================================

const TEMPLATES: Record<string, FlowTemplate> = {
  welcome_menu: WELCOME_MENU,
  faq_bot: FAQ_BOT,
  lead_capture: LEAD_CAPTURE,
  flight_booking_concierge: FLIGHT_BOOKING_CONCIERGE,
  tour_package_concierge: TOUR_PACKAGE_CONCIERGE,
};

export function getFlowTemplate(slug: string): FlowTemplate | null {
  return TEMPLATES[slug] ?? null;
}

export function listFlowTemplates(): FlowTemplate[] {
  return Object.values(TEMPLATES);
}
