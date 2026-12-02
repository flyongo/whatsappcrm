"use client";

import Image from "next/image";
import { cn } from "@/lib/utils";

interface FlyongoLogoProps {
  className?: string;
  wordmarkWidth?: number;
  withTagline?: boolean;
  showCompactMark?: boolean;
}

export function FlyongoIcon({
  size = 32,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <Image
      src="/favicon.svg"
      alt="FLYONGO"
      width={size}
      height={size}
      unoptimized
      className={cn("shrink-0 rounded-lg shadow-xs", className)}
    />
  );
}

export function FlyongoLogo({
  className,
  wordmarkWidth = 112,
  withTagline = false,
  showCompactMark = false,
}: FlyongoLogoProps) {
  const height = withTagline
    ? Math.round((wordmarkWidth * 242) / 666)
    : Math.round((wordmarkWidth * 183) / 666);

  const lightSrc = withTagline
    ? "/assets/brand/flyongo-primary-with-tagline.svg"
    : "/assets/brand/flyongo-primary-wordmark.svg";

  const darkSrc = withTagline
    ? "/assets/brand/flyongo-reverse-with-tagline.svg"
    : "/assets/brand/flyongo-reverse-wordmark.svg";

  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      {showCompactMark && <FlyongoIcon size={30} />}
      <Image
        src={lightSrc}
        alt="FLYONGO"
        width={wordmarkWidth}
        height={height}
        unoptimized
        priority
        className="fo-logo-light h-auto"
      />
      <Image
        src={darkSrc}
        alt="FLYONGO"
        width={wordmarkWidth}
        height={height}
        unoptimized
        priority
        className="fo-logo-dark h-auto"
      />
    </span>
  );
}
