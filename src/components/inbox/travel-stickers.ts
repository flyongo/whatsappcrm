export interface TravelSticker {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
  textColor: string;
}

/**
 * 12 bespoke Flyongo Travel & Tourism stickers styled with Flyongo's
 * 4-color brand palette: Warm Ivory (#FBF3E5), Royal Indigo (#290DAD),
 * Sunset Coral (#FF6045), and Deep Midnight Plum (#181424).
 */
export const TRAVEL_STICKERS: TravelSticker[] = [
  {
    id: "boarding-pass",
    title: "BOARDING PASS",
    subtitle: "READY FOR TAKEOFF",
    emoji: "✈️",
    bgFrom: "#290DAD",
    bgTo: "#4B2EFF",
    accent: "#FF6045",
    textColor: "#FBF3E5",
  },
  {
    id: "visa-approved",
    title: "VISA APPROVED",
    subtitle: "PACK YOUR BAGS",
    emoji: "🛂",
    bgFrom: "#0F766E",
    bgTo: "#14B8A6",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "flash-deal",
    title: "FLASH FARE",
    subtitle: "LIMITED SEATS",
    emoji: "🔥",
    bgFrom: "#FF6045",
    bgTo: "#E11D48",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "bon-voyage",
    title: "BON VOYAGE!",
    subtitle: "HAVE A GREAT TRIP",
    emoji: "🌴",
    bgFrom: "#FBF3E5",
    bgTo: "#F3E5CE",
    accent: "#290DAD",
    textColor: "#181424",
  },
  {
    id: "hotel-confirmed",
    title: "HOTEL BOOKED",
    subtitle: "CHECK-IN READY",
    emoji: "🏨",
    bgFrom: "#181424",
    bgTo: "#290DAD",
    accent: "#FF6045",
    textColor: "#FBF3E5",
  },
  {
    id: "vip-lounge",
    title: "VIP CONCIERGE",
    subtitle: "PRIORITY SUPPORT",
    emoji: "👑",
    bgFrom: "#B45309",
    bgTo: "#D97706",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "lowest-fare",
    title: "PRICE LOCKED",
    subtitle: "BEST NET FARE",
    emoji: "💸",
    bgFrom: "#15803D",
    bgTo: "#16A34A",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "honeymoon",
    title: "HONEYMOON",
    subtitle: "ROMANTIC ESCAPE",
    emoji: "💖",
    bgFrom: "#BE185D",
    bgTo: "#FF6045",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "concierge-247",
    title: "24x7 DESK",
    subtitle: "ALWAYS HERE",
    emoji: "🛎️",
    bgFrom: "#312E81",
    bgTo: "#290DAD",
    accent: "#FF927E",
    textColor: "#FBF3E5",
  },
  {
    id: "adventure",
    title: "ADVENTURE",
    subtitle: "EXPLORE MORE",
    emoji: "🏔️",
    bgFrom: "#0369A1",
    bgTo: "#0EA5E9",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
  {
    id: "safe-travels",
    title: "SAFE TRAVELS",
    subtitle: "FLY WITH FLYONGO",
    emoji: "🧳",
    bgFrom: "#FBF3E5",
    bgTo: "#FCE7D2",
    accent: "#FF6045",
    textColor: "#290DAD",
  },
  {
    id: "payment-ok",
    title: "BOOKING PAID",
    subtitle: "TICKET ISSUING",
    emoji: "✅",
    bgFrom: "#047857",
    bgTo: "#10B981",
    accent: "#FBF3E5",
    textColor: "#FFFFFF",
  },
];

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * Render a 512x512 Flyongo Travel Sticker SVG into a PNG `File`
 * via an offscreen canvas so it uploads cleanly to `chat-media`
 * and delivers as a crisp visual sticker in WhatsApp.
 */
export async function renderStickerToPngFile(sticker: TravelSticker): Promise<File> {
  const size = 512;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${sticker.bgFrom}" />
          <stop offset="100%" stop-color="${sticker.bgTo}" />
        </linearGradient>
      </defs>
      <rect x="24" y="24" width="464" height="464" rx="96" fill="url(#g)" stroke="${sticker.accent}" stroke-width="14"/>
      <circle cx="256" cy="185" r="88" fill="${sticker.accent}" fill-opacity="0.18"/>
      <text x="256" y="220" text-anchor="middle" font-size="112" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">${sticker.emoji}</text>
      <text x="256" y="340" text-anchor="middle" fill="${sticker.textColor}" font-size="42" font-weight="800" letter-spacing="2" font-family="Inter, system-ui, -apple-system, sans-serif">${escapeXml(sticker.title)}</text>
      <rect x="116" y="366" width="280" height="44" rx="22" fill="${sticker.accent}"/>
      <text x="256" y="396" text-anchor="middle" fill="${sticker.bgFrom === "#FBF3E5" ? "#FBF3E5" : "#181424"}" font-size="22" font-weight="700" letter-spacing="1.5" font-family="Inter, system-ui, -apple-system, sans-serif">${escapeXml(sticker.subtitle)}</text>
      <text x="256" y="456" text-anchor="middle" fill="${sticker.textColor}" fill-opacity="0.78" font-size="18" font-weight="700" letter-spacing="3" font-family="Inter, system-ui, -apple-system, sans-serif">FLYONGO.COM</text>
    </svg>
  `.trim();

  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to render sticker"));
      el.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.drawImage(img, 0, 0, size, size);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG export failed"))),
        "image/png",
      );
    });

    return new File([pngBlob], `flyongo-sticker-${sticker.id}.png`, {
      type: "image/png",
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
