---
name: nextjs-react-typescript-pro
description: >-
  Next.js 16 App Router, React 19, TypeScript, Tailwind CSS v4, and accessible
  shadcn/ui engineering runbook focused on Core Web Vitals (LCP, INP, CLS),
  clean state management, and zero-error builds.
---

# Next.js 16 + React + TypeScript Frontend Pro

## 1. App Router & Rendering Discipline
- Keep `page.tsx` and layout shells lightweight; wrap `useSearchParams()` in `<Suspense>` so static prerendering succeeds cleanly.
- Use Server Components by default; add `'use client'` only where interactivity, browser APIs, or hooks are needed.

## 2. Component & State Hygiene
- Keep UI components modular, strictly typed (zero `any`), and free of duplicate control bars.
- Guard async fetches against stale closures/unmounted updates and handle `onValueChange` nullable values cleanly (`v || fallback`).

## 3. Accessibility & Core Web Vitals
- Pair every `<Input>`/`<Select>` with an explicit `<Label>`, keyboard focus ring (`focus-visible:ring-2`), and ARIA attributes.
- Prevent CLS by reserving explicit dimensions on media, charts, and skeletons; verify every change with `npm run typecheck`, `eslint`, and `npm run build`.
