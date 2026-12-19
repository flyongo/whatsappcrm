'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  Bot,
  CheckSquare,
  Command,
  FileSpreadsheet,
  GitBranch,
  Layers,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  Moon,
  Plane,
  Plus,
  Radio,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Workflow,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useTheme } from '@/hooks/use-theme';
import { cn } from '@/lib/utils';

interface CommandItem {
  id: string;
  label: string;
  group: 'Navigate' | 'Quick Actions';
  keywords: string;
  icon: LucideIcon;
  href?: string;
  action?: () => void;
}

export function CommandPalette() {
  const router = useRouter();
  const { mode, toggleMode } = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const items: CommandItem[] = useMemo(
    () => [
      { id: 'nav-dashboard', label: 'Dashboard Overview', group: 'Navigate', keywords: 'home kpi overview metrics', icon: LayoutDashboard, href: '/dashboard' },
      { id: 'nav-inbox', label: 'Omnichannel Inbox', group: 'Navigate', keywords: 'chat whatsapp instagram messenger dm messages', icon: MessageSquare, href: '/inbox' },
      { id: 'nav-notifications', label: 'Notifications', group: 'Navigate', keywords: 'alerts unread', icon: Bell, href: '/notifications' },
      { id: 'nav-contacts', label: 'Contacts, Segments & Lists', group: 'Navigate', keywords: 'leads customers csv export import', icon: Users, href: '/contacts' },
      { id: 'nav-pipelines', label: 'Sales Pipelines & Deals', group: 'Navigate', keywords: 'kanban crm deals stage', icon: GitBranch, href: '/pipelines' },
      { id: 'nav-travel', label: 'Travel Desk & Bookings', group: 'Navigate', keywords: 'flights pnr tours fare rules', icon: Plane, href: '/travel' },
      { id: 'nav-commerce', label: 'WhatsApp Commerce & Orders', group: 'Navigate', keywords: 'catalog products shopify orders cod', icon: ShoppingBag, href: '/commerce' },
      { id: 'nav-forms', label: 'WhatsApp Forms & Interaktive Lists', group: 'Navigate', keywords: 'surveys lead capture submissions', icon: FileSpreadsheet, href: '/forms' },
      { id: 'nav-tasks', label: 'Team Tasks & Follow-ups', group: 'Navigate', keywords: 'todo reminders sla', icon: CheckSquare, href: '/tasks' },
      { id: 'nav-broadcasts', label: 'Broadcast Campaigns', group: 'Navigate', keywords: 'bulk campaign templates analytics', icon: Radio, href: '/broadcasts' },
      { id: 'nav-ads', label: 'Meta Ads Manager & Growth Tools', group: 'Navigate', keywords: 'ctwa click to whatsapp instagram quickflows', icon: Megaphone, href: '/ads' },
      { id: 'nav-channels', label: 'Meta Channels, Lead Ads & MCP Hub', group: 'Navigate', keywords: 'facebook messenger instagram mcp widget', icon: Layers, href: '/channels' },
      { id: 'nav-analytics', label: 'Analytics & AI Q&A', group: 'Navigate', keywords: 'reports heatmap sla csv credits', icon: BarChart3, href: '/analytics' },
      { id: 'nav-automations', label: 'Automations & Triggers', group: 'Navigate', keywords: 'rules keywords delays', icon: Zap, href: '/automations' },
      { id: 'nav-flows', label: 'Visual Flow Builder', group: 'Navigate', keywords: 'chatbot canvas nodes', icon: Workflow, href: '/flows' },
      { id: 'nav-agents', label: 'AI Sales Agents & Voice AI', group: 'Navigate', keywords: 'bot playground intents llm knowledge', icon: Bot, href: '/agents' },
      { id: 'nav-settings', label: 'Workspace Settings', group: 'Navigate', keywords: 'profile members api keys billing', icon: Settings, href: '/settings' },

      { id: 'act-new-broadcast', label: 'Create New Broadcast Campaign', group: 'Quick Actions', keywords: 'send bulk message template', icon: Plus, href: '/broadcasts/new' },
      { id: 'act-ai-campaign', label: 'Launch AI Campaign Agent', group: 'Quick Actions', keywords: 'ab test smart broadcast', icon: Sparkles, href: '/broadcasts/campaign-agent' },
      { id: 'act-templates', label: 'Open Template Studio & Drafts', group: 'Quick Actions', keywords: 'whatsapp template draft preview', icon: FileSpreadsheet, href: '/settings?tab=templates' },
      { id: 'act-wa-config', label: 'WhatsApp API & Token Settings', group: 'Quick Actions', keywords: 'meta token 190 waba phone', icon: Settings, href: '/settings?tab=whatsapp' },
      {
        id: 'act-theme',
        label: `Switch to ${mode === 'dark' ? 'Light' : 'Dark'} Mode`,
        group: 'Quick Actions',
        keywords: 'theme appearance dark light',
        icon: mode === 'dark' ? Sun : Moon,
        action: toggleMode,
      },
    ],
    [mode, toggleMode],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.keywords} ${item.group}`.toLowerCase().includes(q),
    );
  }, [items, query]);

  const safeIndex = Math.min(activeIndex, Math.max(filtered.length - 1, 0));

  function runItem(item: CommandItem) {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
    if (item.action) {
      item.action();
    } else if (item.href) {
      router.push(item.href);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setQuery('');
          setActiveIndex(0);
          setOpen(true);
        }}
        title="Quick Jump & Actions (Ctrl+K)"
        aria-label="Quick Jump & Actions"
        className="inline-flex h-9 items-center gap-2 rounded-xl border border-border/80 bg-muted/50 px-2.5 text-xs text-muted-foreground transition-all duration-150 hover:border-primary/30 hover:bg-muted hover:text-foreground active:scale-95"
      >
        <Search className="size-3.5" />
        <span className="hidden md:inline">Quick jump…</span>
        <kbd className="hidden items-center gap-0.5 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground md:inline-flex">
          <Command className="size-2.5" />K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-lg" showCloseButton={false}>
          <DialogTitle className="sr-only">Quick Jump Command Palette</DialogTitle>
          <div className="flex items-center border-b border-border px-3">
            <Search className="mr-2 size-4 shrink-0 text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((i) =>
                    filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
                  );
                } else if (e.key === 'Enter' && filtered[safeIndex]) {
                  e.preventDefault();
                  runItem(filtered[safeIndex]);
                }
              }}
              placeholder="Jump to any module, template, or action…"
              className="h-11 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            />
          </div>

          <div className="max-h-80 overflow-y-auto p-2">
            {filtered.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No matching modules or actions found.
              </p>
            ) : (
              (['Navigate', 'Quick Actions'] as const).map((grp) => {
                const grpItems = filtered.filter((i) => i.group === grp);
                if (grpItems.length === 0) return null;
                return (
                  <div key={grp} className="mb-2 last:mb-0">
                    <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {grp}
                    </p>
                    {grpItems.map((item) => {
                      const idx = filtered.indexOf(item);
                      const Icon = item.icon;
                      const isActive = idx === safeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => runItem(item)}
                          className={cn(
                            'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                            isActive
                              ? 'bg-primary/15 text-primary'
                              : 'text-foreground hover:bg-muted',
                          )}
                        >
                          <Icon className="size-4 shrink-0" />
                          <span className="flex-1 truncate font-medium">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
