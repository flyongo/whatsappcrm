'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, BrainCircuit, Sparkles, Settings2, BarChart3, BriefcaseBusiness, PhoneIncoming } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiSalesAgents } from '@/components/agents/ai-sales-agents';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiIntentsPanel, VoiceAiPanel } from '@/components/agents/ai-intents-and-voice';
import { AiConfig } from '@/components/settings/ai-config';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'sales' | 'intents' | 'voice' | 'setup' | 'usage';

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const { accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const [tab, setTab] = useState<Tab>('playground');
  const [decided, setDecided] = useState(false);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setTab(data?.configured ? 'playground' : 'setup');
      } catch {
        if (!cancelled) setTab('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="flex items-center gap-2">
        <Bot className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t('title')}
        </h1>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('description')}
      </p>

      {!decided ? (
        <div className="mt-6 space-y-4 animate-pulse">
          <div className="h-9 w-full max-w-md rounded-lg bg-muted" />
          <div className="h-64 rounded-xl border border-border bg-card" />
        </div>
      ) : (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="mt-6"
        >
          <TabsList>
            <TabsTrigger value="playground">
              <Sparkles className="mr-1.5 h-4 w-4" /> {t('tabPlayground')}
            </TabsTrigger>
            <TabsTrigger value="sales">
              <BriefcaseBusiness className="mr-1.5 h-4 w-4" /> {t('tabSalesAgents')}
            </TabsTrigger>
            <TabsTrigger value="intents">
              <BrainCircuit className="mr-1.5 h-4 w-4" /> AI Intent Matching
            </TabsTrigger>
            <TabsTrigger value="voice">
              <PhoneIncoming className="mr-1.5 h-4 w-4" /> Voice AI Calls
            </TabsTrigger>
            <TabsTrigger value="setup">
              <Settings2 className="mr-1.5 h-4 w-4" /> {t('tabSetup')}
            </TabsTrigger>
            {canViewUsage && (
              <TabsTrigger value="usage">
                <BarChart3 className="mr-1.5 h-4 w-4" /> {t('tabUsage')}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="playground" className="mt-4">
            <AiPlayground onGoToSetup={() => setTab('setup')} />
          </TabsContent>

          <TabsContent value="sales" className="mt-4">
            <AiSalesAgents />
          </TabsContent>

          <TabsContent value="intents" className="mt-4">
            <AiIntentsPanel />
          </TabsContent>

          <TabsContent value="voice" className="mt-4">
            <VoiceAiPanel />
          </TabsContent>

          <TabsContent value="setup" className="mt-4">
            <AiConfig />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="usage" className="mt-4">
              <AiUsageCard />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
