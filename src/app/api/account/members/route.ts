// ============================================================
// GET /api/account/members
//
// Lists every member of the caller's account. Any member can call
// it (the Members tab is shown to admins+, but agents/viewers see
// a read-only roster too).
//
// Field visibility
//   Sensitive fields (email) are returned only when the caller is
//   admin+. Agents and viewers see name + avatar + role + joined
//   date only. This mirrors the design decision from the planning
//   phase: "agent/viewer sees names only".
// ============================================================

import { NextResponse } from "next/server";

import { getCurrentAccount, toErrorResponse } from "@/lib/auth/account";
import { canManageMembers, isAccountRole } from "@/lib/auth/roles";
import type { AccountMember, AgentCustomPermissions } from "@/types";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

interface ProfileRow {
  user_id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  account_role: string;
  created_at: string;
  phone?: string | null;
  department?: string | null;
  job_title?: string | null;
  skills?: string[] | null;
  max_concurrent_chats?: number | null;
  auto_assign_enabled?: boolean | null;
  is_suspended?: boolean | null;
  custom_permissions?: AgentCustomPermissions | null;
  shift_hours?: string | null;
  daily_reply_target?: number | null;
  employee_code?: string | null;
  multi_device_enabled?: boolean | null;
  force_password_change?: boolean | null;
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    let { data, error } = await ctx.supabase
      .from("profiles")
      .select(
        "user_id, full_name, email, avatar_url, account_role, created_at, phone, department, job_title, skills, max_concurrent_chats, auto_assign_enabled, is_suspended, custom_permissions, shift_hours, daily_reply_target, employee_code, multi_device_enabled, force_password_change",
      )
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: true });

    // Graceful fallback if migration 085 has not been applied yet
    if (error && (error.code === "42703" || error.message?.includes("column"))) {
      const fallback = await ctx.supabase
        .from("profiles")
        .select("user_id, full_name, email, avatar_url, account_role, created_at")
        .eq("account_id", ctx.accountId)
        .order("created_at", { ascending: true });
      data = (fallback.data ?? []) as typeof data;
      error = fallback.error;
    }

    if (error) {
      console.error("[GET /api/account/members] fetch error:", error);
      return NextResponse.json(
        { error: t('account.members.loadFailed') },
        { status: 500 },
      );
    }

    const canSeeEmails = canManageMembers(ctx.role);

    // Fetch live workload stats per agent (non-fatal if queries fail)
    const openChatsMap = new Map<string, number>();
    const resolvedChatsMap = new Map<string, number>();
    const replies7dMap = new Map<string, number>();

    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const [convRes, msgRes] = await Promise.all([
        ctx.supabase
          .from("conversations")
          .select("assigned_agent_id, status")
          .eq("account_id", ctx.accountId)
          .not("assigned_agent_id", "is", null),
        ctx.supabase
          .from("messages")
          .select("sender_id, conversations!inner(account_id)")
          .eq("conversations.account_id", ctx.accountId)
          .eq("sender_type", "agent")
          .gte("created_at", sevenDaysAgo)
          .not("sender_id", "is", null),
      ]);

      for (const row of (convRes.data ?? []) as Array<{ assigned_agent_id: string | null; status: string }>) {
        if (!row.assigned_agent_id) continue;
        if (row.status === "open" || row.status === "pending") {
          openChatsMap.set(row.assigned_agent_id, (openChatsMap.get(row.assigned_agent_id) ?? 0) + 1);
        } else if (row.status === "closed") {
          resolvedChatsMap.set(row.assigned_agent_id, (resolvedChatsMap.get(row.assigned_agent_id) ?? 0) + 1);
        }
      }

      for (const row of (msgRes.data ?? []) as Array<{ sender_id: string | null }>) {
        if (!row.sender_id) continue;
        replies7dMap.set(row.sender_id, (replies7dMap.get(row.sender_id) ?? 0) + 1);
      }
    } catch {
      // Non-fatal workload stats
    }

    const members: AccountMember[] = ((data ?? []) as ProfileRow[]).flatMap((row) => {
      if (!isAccountRole(row.account_role)) return [];
      return [
        {
          user_id: row.user_id,
          full_name: row.full_name ?? "",
          email: canSeeEmails ? row.email : null,
          avatar_url: row.avatar_url,
          role: row.account_role,
          joined_at: row.created_at,
          phone: canSeeEmails ? (row.phone ?? null) : null,
          department: row.department ?? null,
          job_title: row.job_title ?? null,
          skills: Array.isArray(row.skills) ? row.skills : [],
          max_concurrent_chats: row.max_concurrent_chats ?? 15,
          auto_assign_enabled: row.auto_assign_enabled ?? true,
          is_suspended: row.is_suspended ?? false,
          custom_permissions: row.custom_permissions ?? {},
          shift_hours: row.shift_hours ?? null,
          daily_reply_target: row.daily_reply_target ?? 40,
          employee_code: row.employee_code ?? null,
          multi_device_enabled: row.multi_device_enabled ?? true,
          force_password_change: row.force_password_change ?? false,
          open_chats_count: openChatsMap.get(row.user_id) ?? 0,
          resolved_chats_count: resolvedChatsMap.get(row.user_id) ?? 0,
          messages_sent_7d: replies7dMap.get(row.user_id) ?? 0,
        },
      ];
    });

    return NextResponse.json({ members });
  } catch (err) {
    return toErrorResponse(err);
  }
}
