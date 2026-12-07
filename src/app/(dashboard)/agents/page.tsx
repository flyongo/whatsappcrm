'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, BrainCircuit, Sparkles, Settings2, BarChart3, BriefcaseBusiness, PhoneIncoming, CheckCircle2, AlertCircle } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiSalesAgents } from '@/components/agents/ai-sales-agents';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiIntentsPanel, VoiceAiPanel } from '@/components/agents/ai-intents-and-voice';
import { SelfLearningMemoryCard } from '@/components/agents/self-learning-memory-card';
import { AiConfig } from '@/components/settings/ai-config';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'sales' | 'memory' | 'intents' | 'voice' | 'setup' | 'usage';

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const { accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const [tab, setTab] = useState<Tab>('playground');
  const [decided, setDecided] = useState(false);
  const [engineStatus, setEngineStatus] = useState<{
    configured: boolean;
    provider?: string;
    model?: string;
    is_active?: boolean;
  } | null>(null);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config', { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          const isReady = Boolean(data?.configured && data?.has_key);
          setEngineStatus({
            configured: isReady,
            provider: data?.provider,
            model: data?.model,
            is_active: data?.is_active,
          });
          setTab(isReady ? 'playground' : 'setup');
        }
      } catch {
        if (!cancelled) {
          setEngineStatus({ configured: false });
          setTab('setup');
        }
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
      <div className="flex flex-wrap items-start justify-between gap-3">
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
        </div>

        {decided && engineStatus && (
          <div className="flex flex-wrap items-center gap-2">
            {engineStatus.configured ? (
              <Badge
                variant="outline"
                className="max-w-full whitespace-normal sm:whitespace-nowrap gap-1.5 border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-400"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                AI Ready Everywhere ({engineStatus.provider} · {engineStatus.model})
              </Badge>
            ) : (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                onClick={() => setTab('setup')}
              >
                <AlertCircle className="h-3.5 w-3.5" />
                Attach API Key to Activate All AI Features
              </Button>
            )}
          </div>
        )}
      </div>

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
            <TabsTrigger value="memory">
              <Sparkles className="mr-1.5 h-4 w-4" /> Self-Learning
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

          <TabsContent value="memory" className="mt-4">
            <SelfLearningMemoryCard />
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
