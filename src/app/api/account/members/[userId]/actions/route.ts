import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/ai/admin-client";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    const limit = checkRateLimit(
      `admin:memberAction:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { userId } = await params;
    const body = (await request.json().catch(() => null)) as {
      action?: string;
      targetUserId?: string | null;
    } | null;

    if (!body?.action) {
      return NextResponse.json({ error: "Action is required" }, { status: 400 });
    }

    // Verify target user belongs to caller's account
    const { data: targetProfile, error: targetErr } = await ctx.supabase
      .from("profiles")
      .select("user_id, email, full_name, account_id")
      .eq("user_id", userId)
      .eq("account_id", ctx.accountId)
      .single();

    if (targetErr || !targetProfile) {
      return NextResponse.json({ error: "Team member not found" }, { status: 404 });
    }

    if (body.action === "reassign_chats") {
      const nextAgentId = body.targetUserId ? String(body.targetUserId) : null;
      if (nextAgentId) {
        const { data: destProfile } = await ctx.supabase
          .from("profiles")
          .select("user_id")
          .eq("user_id", nextAgentId)
          .eq("account_id", ctx.accountId)
          .maybeSingle();
        if (!destProfile) {
          return NextResponse.json({ error: "Target teammate not found" }, { status: 404 });
        }
      }

      const { data: updated, error: updErr } = await ctx.supabase
        .from("conversations")
        .update({ assigned_agent_id: nextAgentId })
        .eq("account_id", ctx.accountId)
        .eq("assigned_agent_id", userId)
        .in("status", ["open", "pending"])
        .select("id");

      if (updErr) {
        return NextResponse.json({ error: updErr.message }, { status: 500 });
      }

      return NextResponse.json({
        ok: true,
        reassignedCount: updated?.length ?? 0,
      });
    }

    if (body.action === "send_login_link") {
      if (!targetProfile.email) {
        return NextResponse.json(
          { error: "This member does not have an email address on file." },
          { status: 400 },
        );
      }
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return NextResponse.json(
          { error: "Service role key is not configured." },
          { status: 500 },
        );
      }

      const admin = supabaseAdmin();
      const origin =
        process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") ||
        request.headers.get("origin") ||
        "https://whatsappcrm-orpin.vercel.app";

      const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
        type: "recovery",
        email: targetProfile.email,
        options: { redirectTo: `${origin}/inbox` },
      });

      if (linkErr || !linkData?.properties?.action_link) {
        return NextResponse.json(
          { error: linkErr?.message || "Could not generate login link." },
          { status: 500 },
        );
      }

      return NextResponse.json({
        ok: true,
        loginLink: linkData.properties.action_link,
        email: targetProfile.email,
      });
    }

    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
