---
name: frontend-animations-and-effects
description: >-
  Production frontend animation, visual effects, and micro-interaction runbook:
  GPU-composited CSS transitions, View Transitions API, scroll-driven animations,
  @starting-style entry/exit, Framer Motion / Motion patterns, glassmorphism,
  and reduced-motion accessibility.
---

# Frontend Animations & Visual Effects Runbook

## 1. GPU-Composited Performance Rules
- Animate **only** `transform`, `opacity`, `clip-path`, and `filter` for 60–120fps smoothness; avoid animating `width`, `height`, `top`, `left`, or `margin`.
- Always respect `@media (prefers-reduced-motion: reduce)` (`motion-reduce:transition-none motion-reduce:animate-none`).

## 2. Modern CSS & Native Web APIs
- **Entry / Exit Transitions**: Use `@starting-style` and `allow-discrete` for dialogs, popovers, and mounted cards.
- **View Transitions API**: Use `document.startViewTransition` / Next.js View Transitions for smooth route and tab state morphing.
- **Scroll-Driven Animations**: Use `animation-timeline: view()` / `scroll()` for subtle reveal and parallax effects with zero JS scroll listeners.

## 3. UI Effects & Micro-Interactions
- **Glassmorphism**: `bg-card/80 backdrop-blur-md border border-border/60` with subtle inner highlight (`ring-1 ring-white/5`).
- **Tactile Controls**: Buttons use `transition-all duration-150 active:scale-[0.98]`; cards use `hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5`.
- **Loading & Optimistic States**: Use matched-shape skeletons (`animate-pulse`) and immediate optimistic feedback (`toast`) rather than blocking full-page spinners.
