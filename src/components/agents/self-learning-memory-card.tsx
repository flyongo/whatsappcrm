'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/hooks/use-auth';
import { toast } from 'sonner';
import {
  Brain,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface MemoryStats {
  entryCount: number;
  totalHits: number;
  estimatedTokensSaved: number;
  topQuestions: Array<{
    question: string;
    hits: number;
    savedTokensEstimate: number;
  }>;
}

export function SelfLearningMemoryCard() {
  const { whatsappBusinessName, account } = useAuth();
  const brandName = whatsappBusinessName || account?.name || 'Business';
  const [stats, setStats] = useState<MemoryStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [training, setTraining] = useState(false);
  const [clearing, setClearing] = useState(false);

  const loadStats = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/ai/memory', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as MemoryStats;
        setStats(data);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleTrain = async () => {
    setTraining(true);
    try {
      const res = await fetch('/api/ai/memory/train', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Training failed');
      if (data.stats) setStats(data.stats);
      toast.success(
        `Learned ${data.learnedFromDocs ?? 0} from Docs & ${data.learnedFromChats ?? 0} from Past Chats (0 AI tokens used)`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Training failed');
    } finally {
      setTraining(false);
    }
  };

  const handleClear = async () => {
    setClearing(true);
    try {
      const res = await fetch('/api/ai/memory', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to clear memory');
      toast.success('Self-learning memory cleared');
      await loadStats();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Clear failed');
    } finally {
      setClearing(false);
    }
  };

  return (
    <Card className="border-border bg-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Brain className="h-4 w-4 text-primary" />
            {brandName} Self-Learning Memory &amp; Knowledge Brain
          </CardTitle>
          <CardDescription>
            Automatically learns from every uploaded Knowledge Base document,
            previous customer chats, and verified human agent replies.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void loadStats()}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleTrain()}
            disabled={training}
          >
            {training ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
            )}
            Learn from Past Chats &amp; Docs
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-muted/20 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Learned Q&amp;A Rules
            </p>
            <p className="mt-1 text-2xl font-bold text-foreground">
              {stats?.entryCount ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Instant Cache Hits
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats?.totalHits ?? 0}
            </p>
          </div>
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Estimated AI Tokens Saved
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-2xl font-bold text-primary">
              <Zap className="h-5 w-5" />
              {(stats?.estimatedTokensSaved ?? 0).toLocaleString()}
            </p>
          </div>
        </div>

        {stats && stats.topQuestions.length > 0 ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-foreground">
                Top Learned Travel Questions
              </p>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-muted-foreground hover:text-destructive"
                disabled={clearing}
                onClick={() => void handleClear()}
              >
                <Trash2 className="mr-1 h-3 w-3" />
                Clear Memory
              </Button>
            </div>
            <div className="divide-y divide-border rounded-xl border border-border bg-background">
              {stats.topQuestions.map((q, i) => (
                <div
                  key={`${q.question}-${i}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <span className="font-medium text-foreground truncate max-w-[75%]">
                    {q.question}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <Badge variant="secondary" className="text-[10px]">
                      {q.hits} hits
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      ~{q.savedTokensEstimate} tok saved
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            Click <strong>Learn from Past Chats &amp; Docs</strong> to distill your
            existing Knowledge Base documents and resolved customer chats into
            instant zero-token answers.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
