// ============================================================
// /api/account/members/[userId]
//
//   PATCH  — change a member's role.   Admin+.
//   DELETE — remove a member.          Admin+.
//
// Both delegate to SECURITY DEFINER RPCs from migration 018:
//   - set_member_role(p_user_id, p_new_role)
//   - remove_account_member(p_user_id)
//
// The RPCs do the *real* authorisation work — caller must be
// admin+, target must be in caller's account, target can't be the
// owner, can't be self. The TS layer here only forwards the call
// and maps Postgres SQLSTATEs back to HTTP statuses.
// ============================================================

import { NextResponse } from "next/server";
import type { PostgrestError } from "@supabase/supabase-js";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/ai/admin-client";
import { isAccountRole } from "@/lib/auth/roles";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

// Map known SQLSTATEs from the RPCs (see migration 018) onto HTTP
// statuses. The `error.code` field is the SQLSTATE; the `message`
// is the human-readable RAISE message we put in the migration.
function rpcErrorToResponse(err: PostgrestError): NextResponse {
  if (err.code === "42501") {
    return NextResponse.json({ error: err.message }, { status: 403 });
  }
  if (err.code === "22023") {
    return NextResponse.json({ error: err.message }, { status: 400 });
  }
  console.error("[members route] unexpected RPC error:", err);
  return NextResponse.json(
    { error: t('account.members.updateFailed') },
    { status: 500 },
  );
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberRole:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;

    const body = (await request.json().catch(() => null)) as
      | {
          role?: unknown;
          full_name?: unknown;
          phone?: unknown;
          department?: unknown;
          job_title?: unknown;
          skills?: unknown;
          max_concurrent_chats?: unknown;
          auto_assign_enabled?: unknown;
          is_suspended?: unknown;
          custom_permissions?: unknown;
          shift_hours?: unknown;
          daily_reply_target?: unknown;
          employee_code?: unknown;
          multi_device_enabled?: unknown;
          force_password_change?: unknown;
        }
      | null;

    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    // 1. Optional role change via existing SECURITY DEFINER RPC
    if (body.role !== undefined) {
      const role = body.role;
      if (!isAccountRole(role)) {
        return NextResponse.json(
          { error: t('account.members.roleInvalid') },
          { status: 400 },
        );
      }
      if (role === "owner") {
        return NextResponse.json(
          { error: t('account.members.useTransferOwnership') },
          { status: 400 },
        );
      }

      const { error } = await ctx.supabase.rpc("set_member_role", {
        p_user_id: userId,
        p_new_role: role,
      });
      if (error) return rpcErrorToResponse(error);
    }

    // 2. Optional agent profile, capacity, suspension & granular permission updates
    const profilePatch: Record<string, unknown> = {};
    if (typeof body.full_name === "string" && body.full_name.trim()) {
      profilePatch.full_name = body.full_name.trim().slice(0, 100);
    }
    if (body.phone !== undefined) {
      profilePatch.phone =
        typeof body.phone === "string" && body.phone.trim()
          ? body.phone.trim().slice(0, 32)
          : null;
    }
    if (body.department !== undefined) {
      profilePatch.department =
        typeof body.department === "string" && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : null;
    }
    if (body.job_title !== undefined) {
      profilePatch.job_title =
        typeof body.job_title === "string" && body.job_title.trim()
          ? body.job_title.trim().slice(0, 80)
          : null;
    }
    if (Array.isArray(body.skills)) {
      profilePatch.skills = body.skills
        .map((s) => String(s).trim())
        .filter(Boolean)
        .slice(0, 20);
    }
    if (body.max_concurrent_chats !== undefined) {
      const n = Number(body.max_concurrent_chats);
      if (Number.isFinite(n)) {
        profilePatch.max_concurrent_chats = Math.max(1, Math.min(200, Math.round(n)));
      }
    }
    if (typeof body.auto_assign_enabled === "boolean") {
      profilePatch.auto_assign_enabled = body.auto_assign_enabled;
    }
    if (typeof body.is_suspended === "boolean") {
      if (userId === ctx.userId && body.is_suspended) {
        return NextResponse.json(
          { error: "You cannot suspend your own account." },
          { status: 400 },
        );
      }
      profilePatch.is_suspended = body.is_suspended;
    }
    if (body.custom_permissions && typeof body.custom_permissions === "object") {
      profilePatch.custom_permissions = body.custom_permissions;
    }
    if (body.shift_hours !== undefined) {
      profilePatch.shift_hours =
        typeof body.shift_hours === "string" && body.shift_hours.trim()
          ? body.shift_hours.trim().slice(0, 60)
          : null;
    }
    if (body.daily_reply_target !== undefined) {
      const n = Number(body.daily_reply_target);
      if (Number.isFinite(n)) {
        profilePatch.daily_reply_target = Math.max(1, Math.min(1000, Math.round(n)));
      }
    }
    if (body.employee_code !== undefined) {
      profilePatch.employee_code =
        typeof body.employee_code === "string" && body.employee_code.trim()
          ? body.employee_code.trim().slice(0, 32)
          : null;
    }
    if (typeof body.multi_device_enabled === "boolean") {
      profilePatch.multi_device_enabled = body.multi_device_enabled;
    }
    if (typeof body.force_password_change === "boolean") {
      profilePatch.force_password_change = body.force_password_change;
    }

    if (Object.keys(profilePatch).length > 0) {
      profilePatch.updated_at = new Date().toISOString();
      const db = process.env.SUPABASE_SERVICE_ROLE_KEY ? supabaseAdmin() : ctx.supabase;
      const { error: patchErr } = await db
        .from("profiles")
        .update(profilePatch)
        .eq("user_id", userId)
        .eq("account_id", ctx.accountId);

      if (patchErr) {
        console.error("[members PATCH] profile update error:", patchErr);
        return NextResponse.json(
          { error: patchErr.message || t('account.members.updateFailed') },
          { status: 400 },
        );
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");

    const limit = checkRateLimit(
      `admin:memberRemove:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;

    const { data, error } = await ctx.supabase.rpc("remove_account_member", {
      p_user_id: userId,
    });

    if (error) return rpcErrorToResponse(error);

    return NextResponse.json({ ok: true, newPersonalAccountId: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
