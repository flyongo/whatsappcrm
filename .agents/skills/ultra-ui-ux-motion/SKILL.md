---
name: ultra-ui-ux-motion
description: >-
  Ultra-modern UI/UX, micro-interactions, smooth CSS/React animation effects,
  dark-mode precision, and employee-first CRM workflow design. Activate when
  building, auditing, or upgrading any page, dashboard, dialog, or component.
---

# Ultra UI/UX & Motion Design System

## Core Principles
1. **Zero Clutter & Single Source of Truth**: Never render duplicate controls or competing button rows. Group related actions into a single unified selector + compact quick-pick chips.
2. **Employee-First Plug & Play**: Every workflow must work in 3 steps or fewer — preset/autofill defaults, 1-click primary action, and immediate visual feedback (`toast`, inline status badge, optimistic state).
3. **Purposeful Motion & Micro-Interactions**:
   - Use subtle entrance transitions (`animate-in fade-in-50 slide-in-from-bottom-2 duration-200`), smooth hover/focus rings (`transition-all duration-150`), and tactile press feedback (`active:scale-[0.98]`).
   - Show crisp skeleton placeholders during async loads — never leave blank solid boxes.
4. **High-Contrast Dark & Light Hierarchy**:
   - Pair semantic status pills (`emerald` for active/ready, `amber` for warnings/deprecated, `indigo`/`violet` for AI insights, `destructive` for errors) with clear `text-foreground` and `text-muted-foreground` hierarchy.
5. **Responsive Ergonomics**:
   - Use `grid` layouts with clean breakpoints (`sm:`, `md:`, `lg:`), `min-w-0` / `truncate` to prevent overflow, and sticky/accessible primary CTAs.
