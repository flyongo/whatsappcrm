import { ImageResponse } from "next/og";

// FLYONGO official compact "f." brand mark (#290DAD indigo tile, #FBF3E5 f glyph,
// #FF6045 coral full-stop) rendered dynamically for Next.js `/icon`.

export const runtime = "edge";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#290DAD",
          borderRadius: 6,
        }}
      >
        <svg width="26" height="26" viewBox="0 0 128 128">
          <g transform="translate(24.76 13.6) scale(0.72)">
            <path
              d="M13 140 V63 H2 Q0 63 0 60 V43 Q0 40 3 40 H13 V34 C13 11 28 0 51 0 Q60 0 67 3 Q69 4 69 7 V24 Q69 27 66 26 Q59 24 53 24 C44 24 39 29 39 38 V40 H63 Q66 40 66 43 V60 Q66 63 63 63 H39 V137 Q39 140 36 140 Z"
              fill="#FBF3E5"
            />
            <rect x="82" y="113" width="27" height="27" fill="#FF6045" rx="3.5" />
          </g>
        </svg>
      </div>
    ),
    { ...size },
  );
}
