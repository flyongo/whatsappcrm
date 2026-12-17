'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Briefcase,
  CheckCircle2,
  Camera,
  Megaphone,
  MessageSquare,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

type CapabilitySuite = {
  id: string;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  crmRoute: string;
  crmLabel: string;
  permissions: string[];
  capabilities: string[];
};

const SUITES: CapabilitySuite[] = [
  {
    id: 'whatsapp',
    title: 'WhatsApp Business Platform (v27.0)',
    subtitle: 'Cloud API messaging, Flows, Calling, Templates & Webhooks',
    icon: MessageSquare,
    accent: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/25',
    crmRoute: '/broadcasts',
    crmLabel: 'Open Broadcasts',
    permissions: [
      'whatsapp_business_management',
      'whatsapp_business_messaging',
      'whatsapp_business_manage_events',
    ],
    capabilities: [
      'Send templates, media, interactive lists & WhatsApp Flows',
      'Voice/Video Calling API + Webhooks (calls, flows, echoes, category updates)',
      'Zero-seat-limit multi-agent Inbox & Campaign Broadcasts',
    ],
  },
  {
    id: 'ads',
    title: 'Marketing API, Leads & Ads MCP',
    subtitle: 'Click-to-WhatsApp Ads, Lead Ads & AI Ads MCP Server',
    icon: Megaphone,
    accent: 'text-blue-500 bg-blue-500/10 border-blue-500/25',
    crmRoute: '/ads',
    crmLabel: 'Open Ads Manager',
    permissions: [
      'ads_management',
      'ads_read',
      'ads_mcp_management',
      'leads_retrieval',
      'paid_marketing_messages',
      'pages_manage_ads',
    ],
    capabilities: [
      'Create, pause & optimize CTWA campaigns with live ROAS/CPA',
      'Instant Lead Ads sync into CRM Contacts & Pipelines',
      'AI-driven Ads MCP Server campaign automation',
    ],
  },
  {
    id: 'instagram',
    title: 'Instagram Business & Shopping',
    subtitle: 'DM Inbox, Publishing, Comments, Insights & Product Tags',
    icon: Camera,
    accent: 'text-pink-500 bg-pink-500/10 border-pink-500/25',
    crmRoute: '/inbox',
    crmLabel: 'Open Unified Inbox',
    permissions: [
      'instagram_basic',
      'instagram_manage_messages',
      'instagram_manage_comments',
      'instagram_content_publish',
      'instagram_manage_contents',
      'instagram_manage_insights',
      'instagram_shopping_tag_products',
      'instagram_branded_content_brand',
      'instagram_branded_content_ads_brand',
    ],
    capabilities: [
      'Unified Instagram DM & Comment-to-DM automation',
      'Publish reels/posts, tag catalog products & track insights',
      'Branded content & creator ad permissions',
    ],
  },
  {
    id: 'pages',
    title: 'Facebook Pages & Messenger',
    subtitle: 'Messenger Inbox, Page Posts, Video & Audience Insights',
    icon: Bot,
    accent: 'text-indigo-500 bg-indigo-500/10 border-indigo-500/25',
    crmRoute: '/inbox',
    crmLabel: 'Open Messenger',
    permissions: [
      'pages_messaging',
      'pages_utility_messaging',
      'pages_manage_posts',
      'pages_manage_engagement',
      'pages_manage_metadata',
      'pages_read_engagement',
      'pages_read_user_content',
      'pages_show_list',
      'page_events',
      'publish_video',
      'read_insights',
      'facebook_branded_content_ads_brand',
    ],
    capabilities: [
      'Messenger 24h & utility messaging inside Live Inbox',
      'Publish Page posts/videos & moderate comments',
      'Page engagement & event analytics',
    ],
  },
  {
    id: 'catalog',
    title: 'Catalog & Commerce API',
    subtitle: 'Product & Travel Inventory Sync across Meta',
    icon: ShoppingBag,
    accent: 'text-amber-500 bg-amber-500/10 border-amber-500/25',
    crmRoute: '/travel-catalogs',
    crmLabel: 'Open Catalogs',
    permissions: ['catalog_management'],
    capabilities: [
      'Sync inventory feeds to WhatsApp Commerce & Instagram Shopping',
      'Multi-product carousel & catalog message templates',
    ],
  },
  {
    id: 'business',
    title: 'Business Portfolio & Threads',
    subtitle: 'Business Manager, App Solutions & Threads API',
    icon: Briefcase,
    accent: 'text-violet-500 bg-violet-500/10 border-violet-500/25',
    crmRoute: '/settings?tab=whatsapp',
    crmLabel: 'WhatsApp Config',
    permissions: [
      'business_management',
      'manage_app_solution',
      'threads_business_basic',
    ],
    capabilities: [
      'Manage Business Portfolio assets & partner app solutions',
      'Threads business profile & content publishing',
    ],
  },
];

export function MetaCapabilitiesHub() {
  const [selected, setSelected] = useState<string>('all');
  const visible = selected === 'all' ? SUITES : SUITES.filter((s) => s.id === selected);

  return (
    <section className="rounded-2xl border border-border bg-card/80 p-5 shadow-sm backdrop-blur-md space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Sparkles className="size-4 text-primary" />
            Meta App Capabilities Matrix (34 Permissions)
          </h2>
          <p className="text-xs text-muted-foreground">
            Everything your connected Meta App (v27.0) unlocks inside this CRM.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelected('all')}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
              selected === 'all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted',
            )}
          >
            All (6)
          </button>
          {SUITES.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelected(s.id)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
                selected === s.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:bg-muted',
              )}
            >
              {s.title.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((suite) => {
          const Icon = suite.icon;
          return (
            <div
              key={suite.id}
              className="flex flex-col justify-between rounded-xl border border-border bg-background/60 p-4 transition-all hover:border-primary/40 hover:shadow-md"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className={cn('inline-flex size-9 items-center justify-center rounded-lg border', suite.accent)}>
                      <Icon className="size-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{suite.title}</h3>
                      <p className="text-[11px] text-muted-foreground">{suite.subtitle}</p>
                    </div>
                  </div>
                </div>

                <ul className="space-y-1.5 text-xs text-muted-foreground">
                  {suite.capabilities.map((cap) => (
                    <li key={cap} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-500" />
                      <span>{cap}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap gap-1 pt-1">
                  {suite.permissions.map((perm) => (
                    <Badge key={perm} variant="secondary" className="font-mono text-[10px] font-normal">
                      {perm}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="mt-4 border-t border-border/60 pt-3">
                <Link
                  href={suite.crmRoute}
                  className="inline-flex text-xs font-medium text-primary hover:underline"
                >
                  {suite.crmLabel} →
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
