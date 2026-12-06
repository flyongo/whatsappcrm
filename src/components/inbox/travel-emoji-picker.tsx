"use client";

import { useState } from "react";
import { Smile, Plane, Hotel, Sparkles, Tag } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const EMOJI_CATEGORIES = [
  {
    id: "travel",
    label: "Trips & Places",
    icon: Plane,
    emojis: [
      "✈️", "🛫", "🛬", "🧳", "🛂", "🎫", "🗺️", "🧭",
      "🏖️", "🏝️", "🏔️", "🌴", "☀️", "🌅", "🌊", "⛱️",
      "🕌", "🗼", "🗽", "🏰", "🎡", "🎢", "🏕️", "📸",
    ],
  },
  {
    id: "stay",
    label: "Stay & Ride",
    icon: Hotel,
    emojis: [
      "🏨", "🏩", "🛏️", "🛁", "🍽️", "🥂", "☕", "🥐",
      "🚕", "🚗", "🚌", "🚂", "🚄", "🚢", "🛥️", "🚁",
      "📍", "🛎️", "🔑", "📶", "🛍️", "💳", "🧾", "📆",
    ],
  },
  {
    id: "deals",
    label: "Deals & VIP",
    icon: Tag,
    emojis: [
      "🔥", "✨", "⚡", "💥", "🏷️", "💸", "💰", "💎",
      "🎁", "🎉", "🎊", "🚀", "⭐", "🌟", "👑", "🏆",
      "📣", "⏰", "⏳", "✅", "☑️", "🔒", "🛡️", "💯",
    ],
  },
  {
    id: "smileys",
    label: "Care & Chat",
    icon: Sparkles,
    emojis: [
      "😊", "😄", "🤩", "😍", "🥰", "🤗", "🙌", "👏",
      "🙏", "🤝", "👍", "👌", "❤️", "🧡", "💚", "💙",
      "💬", "📞", "📲", "👋", "🫡", "😎", "🥳", "🫶",
    ],
  },
] as const;

export function TravelEmojiPicker({
  disabled,
  onPick,
}: {
  disabled?: boolean;
  onPick: (emoji: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [activeCat, setActiveCat] = useState<string>("travel");

  const current =
    EMOJI_CATEGORIES.find((c) => c.id === activeCat) ?? EMOJI_CATEGORIES[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        disabled={disabled}
        aria-label="Travel & Emoji Picker"
        title="Travel & Emoji Picker"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full p-0 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Smile className="h-4 w-4" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="w-72 border-border/80 bg-popover/95 p-2.5 shadow-xl backdrop-blur-md sm:w-80"
      >
        <div className="mb-2 flex items-center gap-1 border-b border-border/60 pb-2">
          {EMOJI_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            const selected = cat.id === current.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCat(cat.id)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-all",
                  selected
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                title={cat.label}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden truncate sm:inline">{cat.label.split(" ")[0]}</span>
              </button>
            );
          })}
        </div>

        <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {current.label}
        </p>

        <div className="grid grid-cols-8 gap-1">
          {current.emojis.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => {
                onPick(emoji);
                setOpen(false);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-lg transition-transform hover:scale-125 hover:bg-muted active:scale-95"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
