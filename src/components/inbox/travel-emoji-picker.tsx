"use client";

import { useState } from "react";
import { Smile, Plane, Palmtree, Hotel, Tag, Sparkles, Sticker, Loader2 } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { TRAVEL_STICKERS, type TravelSticker } from "./travel-stickers";

const EMOJI_CATEGORIES = [
  {
    id: "travel",
    label: "Trips & Air",
    icon: Plane,
    emojis: [
      "✈️", "🛫", "🛬", "💺", "🧳", "🛂", "🛃", "🎫",
      "🗺️", "🧭", "🌍", "🌎", "🌏", "🚂", "🚄", "🚆",
      "🚌", "🚕", "🚗", "🚙", "🚢", "⛴️", "🛥️", "🚁",
    ],
  },
  {
    id: "places",
    label: "Beach & Landmarks",
    icon: Palmtree,
    emojis: [
      "🏖️", "🏝️", "🏔️", "⛰️", "🌋", "🏜️", "🏕️", "🌴",
      "☀️", "🌤️", "🌅", "🌄", "🌊", "⛱️", "🌅", "🌈",
      "🕌", "🗼", "🗽", "🏰", "🏯", "⛩️", "🎡", "🎢",
    ],
  },
  {
    id: "stay",
    label: "Stay & Food",
    icon: Hotel,
    emojis: [
      "🏨", "🏩", "Resort", "🛏️", "🛋️", "🛁", "🛎️", "🔑",
      "🍽️", "🥂", "🍷", "🍹", "☕", "🥐", "🍕", "🍛",
      "📍", "📌", "📶", "🛍️", "💳", "🧾", "📆", "📸",
    ].filter((e) => e !== "Resort"),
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
  sendingSticker,
  onPick,
  onPickSticker,
}: {
  disabled?: boolean;
  sendingSticker?: boolean;
  onPick: (emoji: string) => void;
  onPickSticker?: (sticker: TravelSticker) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"emojis" | "stickers">("emojis");
  const [activeCat, setActiveCat] = useState<string>("travel");

  const current =
    EMOJI_CATEGORIES.find((c) => c.id === activeCat) ?? EMOJI_CATEGORIES[0];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        disabled={disabled}
        aria-label="Travel Emojis & Stickers"
        title="Travel Emojis & Stickers"
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full p-0 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        {sendingSticker ? (
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
        ) : (
          <Smile className="h-4 w-4" />
        )}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className="w-80 border-border/80 bg-popover/95 p-2.5 shadow-xl backdrop-blur-md sm:w-96"
      >
        {/* Top Mode Switcher: Emojis vs Flyongo Travel Stickers */}
        <div className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          <button
            type="button"
            onClick={() => setMode("emojis")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all",
              mode === "emojis"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Smile className="h-3.5 w-3.5" />
            Travel Emojis
          </button>
          <button
            type="button"
            onClick={() => setMode("stickers")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all",
              mode === "stickers"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Sticker className="h-3.5 w-3.5 text-primary" />
            Travel Stickers
          </button>
        </div>

        {mode === "emojis" ? (
          <>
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
                      "flex flex-1 items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-all",
                      selected
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                    title={cat.label}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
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
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-lg transition-transform hover:scale-125 hover:bg-muted active:scale-95"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="space-y-2">
            <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              1-Tap Flyongo Travel Stickers (Sends Instantly)
            </p>
            <div className="grid max-h-64 grid-cols-3 gap-2 overflow-y-auto pr-0.5">
              {TRAVEL_STICKERS.map((sticker) => (
                <button
                  key={sticker.id}
                  type="button"
                  disabled={sendingSticker || !onPickSticker}
                  onClick={() => {
                    onPickSticker?.(sticker);
                    setOpen(false);
                  }}
                  className="group flex flex-col items-center justify-center rounded-2xl border p-2 text-center shadow-sm transition-all hover:scale-[1.03] hover:shadow-md active:scale-95 disabled:opacity-50"
                  style={{
                    background: `linear-gradient(135deg, ${sticker.bgFrom}, ${sticker.bgTo})`,
                    borderColor: sticker.accent,
                    color: sticker.textColor,
                  }}
                >
                  <span className="text-2xl leading-none transition-transform group-hover:scale-110">
                    {sticker.emoji}
                  </span>
                  <span className="mt-1.5 text-[9px] font-extrabold leading-tight tracking-wide">
                    {sticker.title}
                  </span>
                  <span
                    className="mt-1 rounded-full px-1.5 py-0.5 text-[7px] font-bold"
                    style={{
                      backgroundColor: sticker.accent,
                      color: sticker.bgFrom === "#FBF3E5" ? "#FBF3E5" : "#181424",
                    }}
                  >
                    {sticker.subtitle}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
