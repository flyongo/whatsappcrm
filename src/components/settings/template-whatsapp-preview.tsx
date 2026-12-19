'use client';

import { LinkifyText } from '@/lib/inbox/linkify-text';
import { useState } from 'react';
import {
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Phone,
  Reply,
  ShoppingBag,
  Video,
  Workflow,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/use-auth';
import type { TemplateButton, TemplateCarouselCard } from '@/types';

interface TemplateWhatsappPreviewProps {
  name?: string;
  headerType?: 'none' | 'text' | 'image' | 'video' | 'document' | null;
  headerText?: string | null;
  headerMediaUrl?: string | null;
  bodyText: string;
  bodySamples?: string[];
  footerText?: string | null;
  buttons?: TemplateButton[] | null;
  templateFormat?: string | null;
  carouselCards?: TemplateCarouselCard[] | null;
  compact?: boolean;
  className?: string;
}

function substituteVars(text: string, samples: string[] = []): string {
  return text.replace(/\{\{(\d+)\}\}/g, (match, numStr) => {
    const idx = Number(numStr) - 1;
    const sample = samples[idx]?.trim();
    return sample ? sample : match;
  });
}

export function TemplateWhatsappPreview({
  name,
  headerType,
  headerText,
  headerMediaUrl,
  bodyText,
  bodySamples = [],
  footerText,
  buttons = [],
  templateFormat,
  carouselCards = [],
  compact = false,
  className,
}: TemplateWhatsappPreviewProps) {
  const { logoUrl, whatsappBusinessName, account } = useAuth();
  const displayBiz = whatsappBusinessName || account?.name || 'Business Account';
  const renderedBody = substituteVars(bodyText || 'Your message body will appear here…', bodySamples);
  const effectiveButtons = buttons ?? [];
  const [photoIndex, setPhotoIndex] = useState(0);
  const photo = ['/api/whatsapp/profile/photo', logoUrl][photoIndex];
  const effectiveCarousel = carouselCards ?? [];

  return (
    <div
      className={cn(
        'overflow-hidden rounded-2xl border border-border bg-[#efeae2] text-[#111b21] shadow-md dark:bg-[#0b141a] dark:text-slate-100',
        className,
      )}
    >
      {/* WhatsApp-style top bar */}
      <div className="flex items-center justify-between border-b border-black/10 bg-[#075e54] px-3.5 py-2.5 text-white dark:border-white/10 dark:bg-[#202c33]">
        <div className="flex items-center gap-2.5 min-w-0">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo}
              onError={() => setPhotoIndex(index => index + 1)}
              alt={displayBiz}
              className="size-8 shrink-0 rounded-full border border-white/20 object-cover"
            />
          ) : (
            <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white">
              {displayBiz.charAt(0).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-white">
              {displayBiz}
            </p>
            <p className="truncate text-[10px] text-emerald-200 dark:text-emerald-400">
              {name?.trim() || 'template_preview'} · Official Business
            </p>
          </div>
        </div>
        <span className="rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide text-white/90">
          {templateFormat && templateFormat !== 'DEFAULT' ? templateFormat.replace(/_/g, ' ') : 'WhatsApp'}
        </span>
      </div>

      {/* Chat wallpaper + bubble */}
      <div
        className={cn(
          "space-y-2 bg-[url('/inbox-doodle.svg')] bg-repeat p-3.5",
          compact ? 'max-h-72 overflow-y-auto' : '',
        )}
      >
        <div className="max-w-[92%] overflow-hidden rounded-xl rounded-tl-xs bg-white text-[#111b21] shadow-sm dark:bg-[#202c33] dark:text-slate-100">
          {/* Header */}
          {headerType === 'text' && headerText && (
            <div className="px-3 pt-2.5 text-[13px] font-bold text-inherit">
              {headerText}
            </div>
          )}

          {headerType === 'image' && (
            <div className="m-1.5 overflow-hidden rounded-lg bg-slate-200/80 dark:bg-black/30">
              {headerMediaUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={headerMediaUrl}
                  alt="Template header"
                  className="max-h-40 w-full object-cover"
                />
              ) : (
                <div className="flex h-28 items-center justify-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <ImageIcon className="size-4" /> Image Header
                </div>
              )}
            </div>
          )}

          {headerType === 'video' && (
            <div className="m-1.5 flex h-28 items-center justify-center gap-1.5 rounded-lg bg-slate-800/90 text-xs text-slate-100 dark:bg-black/40 dark:text-slate-300">
              <Video className="size-4 text-emerald-400" />
              {headerMediaUrl ? 'Video Header Ready' : 'Video Header'}
            </div>
          )}

          {headerType === 'document' && (
            <div className="m-1.5 flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2.5 text-xs text-slate-700 dark:bg-black/30 dark:text-slate-200">
              <FileText className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span className="truncate">
                {headerMediaUrl ? headerMediaUrl.split('/').pop() || 'Document.pdf' : 'Document Header (.pdf)'}
              </span>
            </div>
          )}

          {/* Body */}
          <div className="whitespace-pre-wrap break-words px-3 py-2 text-[13px] leading-relaxed text-[#111b21] dark:text-slate-100">
            <LinkifyText text={renderedBody} isAgent={false} />
          </div>

          {/* Footer + timestamp */}
          <div className="flex items-end justify-between gap-2 px-3 pb-2">
            <span className="text-[11px] text-[#667781] dark:text-slate-400">{footerText || ''}</span>
            <span className="shrink-0 text-[10px] text-[#667781] dark:text-slate-400">12:00 PM</span>
          </div>

          {/* Interactive Buttons */}
          {effectiveButtons.length > 0 && (
            <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-white/10 dark:border-white/10">
              {effectiveButtons.map((btn, i) => (
                <div
                  key={i}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[#027eb5] dark:text-[#53bdeb]"
                >
                  {btn.type === 'URL' ? (
                    <ExternalLink className="size-3.5" />
                  ) : btn.type === 'PHONE_NUMBER' ? (
                    <Phone className="size-3.5" />
                  ) : btn.type === 'COPY_CODE' ? (
                    <Copy className="size-3.5" />
                  ) : btn.type === 'CATALOG' ? (
                    <ShoppingBag className="size-3.5" />
                  ) : btn.type === 'FLOW' ? (
                    <Workflow className="size-3.5" />
                  ) : (
                    <Reply className="size-3.5" />
                  )}
                  <span className="truncate">{btn.text || btn.type}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Carousel Cards Preview */}
        {templateFormat === 'CAROUSEL' && effectiveCarousel.length > 0 && (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {effectiveCarousel.map((card, idx) => (
              <div
                key={idx}
                className="w-44 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white text-[#111b21] shadow-sm dark:border-white/10 dark:bg-[#202c33] dark:text-slate-100"
              >
                {card.header_media_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={card.header_media_url}
                    alt={`Card ${idx + 1}`}
                    className="h-24 w-full object-cover"
                  />
                ) : (
                  <div className="flex h-24 items-center justify-center bg-slate-200/80 text-[11px] text-slate-600 dark:bg-black/30 dark:text-slate-400">
                    Card {idx + 1} Media
                  </div>
                )}
                <p className="line-clamp-3 p-2 text-[11px] text-[#111b21] dark:text-slate-200">
                  <LinkifyText text={card.body_text || `Card ${idx + 1} copy`} isAgent={false} />
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
