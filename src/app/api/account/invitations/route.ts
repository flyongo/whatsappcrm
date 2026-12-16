// ============================================================
// /api/account/invitations
//
//   GET  — list outstanding (un-redeemed, non-expired) invites.
//   POST — create a new invite link.
//
// Both admin+. The list endpoint is what the Members tab uses to
// populate the "Pending invitations" section; create is what the
// "Invite member" dialog calls.
//
// IMPORTANT: the plaintext token is returned exactly ONCE — in
// the POST response. We store only the SHA-256 hash on the row,
// so neither GET nor a future PATCH can ever resurface the
// link. The admin sees it in the creation modal, copies it, and
// shares it via WhatsApp/Slack/whatever they like. If they
// dismiss the modal without copying, the only recourse is to
// revoke and re-issue.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { supabaseAdmin } from "@/lib/ai/admin-client";
import {
  clampExpiryDays,
  generateInviteToken,
  inviteExpiresAt,
  inviteUrl,
} from "@/lib/auth/invitations";
import { isAccountRole } from "@/lib/auth/roles";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { getT } from "@/lib/i18n/translate";

const t = getT("Api");

// Resolve the base URL we publish invite links under.
//
// Resolution order, first match wins:
//
//   1. `NEXT_PUBLIC_SITE_URL` — admin's explicit config. Trumps
//      everything; if you set this, that's where links point.
//   2. `X-Forwarded-Host` (+ `X-Forwarded-Proto`) — set by every
//      reverse proxy in front of the app: Hostinger Managed
//      Node.js, Vercel, Cloudflare, nginx. This is what makes
//      invite links Just Work in production without forcing the
//      operator to set an env var.
//   3. `Host` header + the protocol the request arrived on —
//      bare deployments without a proxy.
//   4. Last-resort marketing-site fallback. Only hit if the
//      request has no Host header at all, which is essentially
//      impossible from a real browser. Logs a warning so the
//      operator can spot the misconfig.
//
// Defense-in-depth: `ALLOWED_INVITE_HOSTS`
//
//   The request-header path (#2 and #3 above) trusts whatever
//   hostname the client (or proxy) puts in the header. On a
//   typical proxied deploy (Vercel / Hostinger / Cloudflare) the
//   proxy overwrites these so they're trustworthy. On a bare
//   deployment exposed to the public internet, an attacker could
//   POST directly with a crafted `Host: phishing.example` and
//   receive an invite URL pointing at their site.
//
//   When `ALLOWED_INVITE_HOSTS` is set (comma-separated hostnames),
//   we validate the derived host against the list. Anything not
//   on the list falls back to NEXT_PUBLIC_SITE_URL / configured origin.
//
// Resolution order removes upstream template marketing domain fallbacks.
function parseAllowedHosts(): readonly string[] | null {
  const raw = process.env.ALLOWED_INVITE_HOSTS?.trim();
  if (!raw) return null;
  const list = raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

function isHostAllowed(
  hostname: string,
  allowList: readonly string[] | null,
): boolean {
  if (!allowList) return true; // No allow-list → permissive (legacy behavior).
  return allowList.includes(hostname.toLowerCase());
}

function getBaseUrl(request: Request): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");

  const allowList = parseAllowedHosts();
  const forwardedHost = request.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost && isHostAllowed(forwardedHost, allowList)) {
    return `${forwardedProto || "https"}://${forwardedHost}`;
  }

  const host = request.headers.get("host")?.trim();
  if (host && isHostAllowed(host, allowList)) {
    // The protocol on `request.url` is whatever the framework saw —
    // reliable for bare deployments where no proxy is rewriting it.
    const reqProto = new URL(request.url).protocol.replace(":", "");
    return `${reqProto}://${host}`;
  }

  // We fall through here when EITHER no Host header was present at
  // all (essentially impossible from a real browser) OR an
  // ALLOWED_INVITE_HOSTS list was set and neither candidate matched
  // it. The warning is the operator's signal that someone is
  // probing the API with a spoofed Host header.
  if (allowList && (forwardedHost || host)) {
    console.warn(
      "[POST /api/account/invitations] rejected non-allow-listed host:",
      { forwardedHost, host, allowList },
    );
  } else {
    console.warn(
      "[POST /api/account/invitations] could not derive base URL from request; falling back to NEXT_PUBLIC_SITE_URL / deployment host",
    );
  }
  return process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/+$/, "") || "https://whatsappcrm-orpin.vercel.app";
}

const MAX_LABEL_LEN = 80;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export async function GET() {
  try {
    const ctx = await requireRole("admin");

    const nowIso = new Date().toISOString();
    let { data, error } = await ctx.supabase
      .from("account_invitations")
      .select(
        "id, role, label, invited_email, invited_name, invited_phone, department, job_title, skills, max_concurrent_chats, employee_code, multi_device_enabled, invite_mode, email_dispatched_at, created_by_user_id, created_at, expires_at, accepted_at, accepted_by_user_id",
      )
      .eq("account_id", ctx.accountId)
      .is("accepted_at", null)
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false });

    // Graceful fallback if migration 085 has not been applied yet
    if (error && (error.code === "42703" || error.message?.includes("column"))) {
      const fallback = await ctx.supabase
        .from("account_invitations")
        .select(
          "id, role, label, created_by_user_id, created_at, expires_at, accepted_at, accepted_by_user_id",
        )
        .eq("account_id", ctx.accountId)
        .is("accepted_at", null)
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false });
      data = (fallback.data ?? []) as typeof data;
      error = fallback.error;
    }

    if (error) {
      console.error("[GET /api/account/invitations] fetch error:", error);
      return NextResponse.json(
        { error: t('account.invitations.loadFailed') },
        { status: 500 },
      );
    }

    return NextResponse.json({ invitations: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");

    // 30/min per user. The Members tab is a clicks-only UI so any
    // legitimate admin is far below this; the cap exists to keep
    // a script run in a loop or a compromised admin session from
    // flooding `account_invitations` with rows.
    const limit = checkRateLimit(
      `admin:inviteCreate:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as
      | {
          role?: unknown;
          expiresInDays?: unknown;
          label?: unknown;
          email?: unknown;
          fullName?: unknown;
          phone?: unknown;
          department?: unknown;
          jobTitle?: unknown;
          skills?: unknown;
          maxConcurrentChats?: unknown;
          employeeCode?: unknown;
          multiDeviceEnabled?: unknown;
          forcePasswordChange?: unknown;
          mode?: unknown;
          temporaryPassword?: unknown;
        }
      | null;

    const role = body?.role;
    if (!isAccountRole(role) || role === "owner") {
      return NextResponse.json(
        { error: t('account.invitations.roleInvalid') },
        { status: 400 },
      );
    }

    const email =
      typeof body?.email === "string" && body.email.trim()
        ? body.email.trim().toLowerCase()
        : null;
    if (email && !EMAIL_RE.test(email)) {
      return NextResponse.json(
        { error: "Please enter a valid email address." },
        { status: 400 },
      );
    }

    const fullName =
      typeof body?.fullName === "string" && body.fullName.trim()
        ? body.fullName.trim().slice(0, 100)
        : null;
    const phone =
      typeof body?.phone === "string" && body.phone.trim()
        ? body.phone.trim().slice(0, 32)
        : null;
    const department =
      typeof body?.department === "string" && body.department.trim()
        ? body.department.trim().slice(0, 60)
        : null;
    const jobTitle =
      typeof body?.jobTitle === "string" && body.jobTitle.trim()
        ? body.jobTitle.trim().slice(0, 80)
        : null;
    const skills = Array.isArray(body?.skills)
      ? body.skills
          .map((s) => String(s).trim())
          .filter(Boolean)
          .slice(0, 15)
      : [];
    const maxConcurrentChatsRaw = Number(body?.maxConcurrentChats);
    const maxConcurrentChats = Number.isFinite(maxConcurrentChatsRaw)
      ? Math.max(1, Math.min(200, Math.round(maxConcurrentChatsRaw)))
      : 15;
    const employeeCode =
      typeof body?.employeeCode === "string" && body.employeeCode.trim()
        ? body.employeeCode.trim().slice(0, 32)
        : null;
    const multiDeviceEnabled =
      typeof body?.multiDeviceEnabled === "boolean" ? body.multiDeviceEnabled : true;
    const forcePasswordChange =
      typeof body?.forcePasswordChange === "boolean" ? body.forcePasswordChange : false;

    const requestedMode =
      body?.mode === "direct" || body?.mode === "email" || body?.mode === "link"
        ? body.mode
        : email
          ? "email"
          : "link";

    const baseUrl = getBaseUrl(request);

    // Mode: Instant Employee Provisioning (creates Auth user + links profile directly)
    if (requestedMode === "direct") {
      if (!email) {
        return NextResponse.json(
          { error: "Email address is required for instant employee account creation." },
          { status: 400 },
        );
      }
      if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
        return NextResponse.json(
          { error: "Server service-role key is not configured for instant provisioning." },
          { status: 500 },
        );
      }

      const customPwd =
        typeof body?.temporaryPassword === "string" ? body.temporaryPassword.trim() : "";
      if (customPwd && customPwd.length < 8) {
        return NextResponse.json(
          { error: "Temporary password must be at least 8 characters." },
          { status: 400 },
        );
      }
      const temporaryPassword = customPwd || generateTempPassword();
      const admin = supabaseAdmin();

      const { data: createdUser, error: createUserErr } = await admin.auth.admin.createUser({
        email,
        password: temporaryPassword,
        email_confirm: true,
        user_metadata: {
          full_name: fullName || email.split("@")[0],
          department,
          job_title: jobTitle,
          employee_code: employeeCode,
          force_password_change: forcePasswordChange,
        },
      });

      if (createUserErr || !createdUser?.user) {
        return NextResponse.json(
          {
            error:
              createUserErr?.message ||
              "Could not create employee account. Use Email + Link Invite if this email already has an account.",
          },
          { status: 400 },
        );
      }

      const newUserId = createdUser.user.id;
      const profilePayload: Record<string, unknown> = {
        user_id: newUserId,
        account_id: ctx.accountId,
        account_role: role,
        full_name: fullName || email.split("@")[0],
        email,
        role: "user",
        phone,
        department,
        job_title: jobTitle,
        skills,
        max_concurrent_chats: maxConcurrentChats,
        employee_code: employeeCode,
        multi_device_enabled: multiDeviceEnabled,
        force_password_change: forcePasswordChange,
        auto_assign_enabled: true,
        is_suspended: false,
      };

      const { error: profErr } = await admin
        .from("profiles")
        .upsert(profilePayload, { onConflict: "user_id" });

      if (profErr) {
        // Fallback if migration 085 columns are not yet present
        await admin.from("profiles").upsert(
          {
            user_id: newUserId,
            account_id: ctx.accountId,
            account_role: role,
            full_name: fullName || email.split("@")[0],
            email,
            role: "user",
          },
          { onConflict: "user_id" },
        );
      }

      return NextResponse.json(
        {
          provisioned: true,
          mode: "direct",
          member: {
            user_id: newUserId,
            email,
            full_name: fullName || email.split("@")[0],
            role,
            department,
            job_title: jobTitle,
            employee_code: employeeCode,
            multi_device_enabled: multiDeviceEnabled,
            force_password_change: forcePasswordChange,
          },
          temporaryPassword,
          loginUrl: `${baseUrl}/login`,
        },
        { status: 201 },
      );
    }

    const expiresInDaysRaw = body?.expiresInDays;
    const expiresInDays =
      typeof expiresInDaysRaw === "number" ? expiresInDaysRaw : undefined;
    const expiryDays = clampExpiryDays(expiresInDays);
    const expiresAt = inviteExpiresAt(expiryDays);

    let label: string | null = null;
    if (typeof body?.label === "string") {
      const trimmed = body.label.trim();
      if (trimmed.length > MAX_LABEL_LEN) {
        return NextResponse.json(
          { error: t('account.invitations.labelTooLong', { max: MAX_LABEL_LEN }) },
          { status: 400 },
        );
      }
      label = trimmed === "" ? null : trimmed;
    }
    if (!label && (fullName || email)) {
      label = [fullName, email].filter(Boolean).join(" · ").slice(0, MAX_LABEL_LEN);
    }

    const { token, hash } = generateInviteToken();

    let { data, error } = await ctx.supabase
      .from("account_invitations")
      .insert({
        account_id: ctx.accountId,
        token_hash: hash,
        role,
        created_by_user_id: ctx.userId,
        label,
        invited_email: email,
        invited_name: fullName,
        invited_phone: phone,
        department,
        job_title: jobTitle,
        skills,
        max_concurrent_chats: maxConcurrentChats,
        employee_code: employeeCode,
        multi_device_enabled: multiDeviceEnabled,
        invite_mode: requestedMode,
        expires_at: expiresAt.toISOString(),
      })
      .select(
        "id, role, label, invited_email, invited_name, department, job_title, employee_code, multi_device_enabled, invite_mode, expires_at, created_at",
      )
      .single();

    if (error && (error.code === "42703" || error.message?.includes("column"))) {
      const fallback = await ctx.supabase
        .from("account_invitations")
        .insert({
          account_id: ctx.accountId,
          token_hash: hash,
          role,
          created_by_user_id: ctx.userId,
          label,
          expires_at: expiresAt.toISOString(),
        })
        .select("id, role, label, expires_at, created_at")
        .single();
      data = fallback.data as typeof data;
      error = fallback.error;
    }

    if (error || !data) {
      console.error("[POST /api/account/invitations] insert error:", error);
      return NextResponse.json(
        { error: t('account.invitations.createFailed') },
        { status: 500 },
      );
    }

    const generatedUrl = inviteUrl(token, baseUrl);
    let emailDispatched = false;
    let emailNote: string | null = null;

    if (requestedMode === "email" && email && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const admin = supabaseAdmin();
        const { error: mailErr } = await admin.auth.admin.inviteUserByEmail(email, {
          redirectTo: generatedUrl,
          data: {
            full_name: fullName || undefined,
            department: department || undefined,
            job_title: jobTitle || undefined,
            invited_to_account: ctx.accountId,
          },
        });
        if (!mailErr) {
          emailDispatched = true;
          await admin
            .from("account_invitations")
            .update({ email_dispatched_at: new Date().toISOString() })
            .eq("id", data.id);
        } else {
          emailNote = mailErr.message;
        }
      } catch (e) {
        emailNote = e instanceof Error ? e.message : "Email dispatch unavailable";
      }
    }

    return NextResponse.json(
      {
        invitation: data,
        // Plaintext payload — visible to the admin exactly once.
        token,
        url: generatedUrl,
        expiresInDays: expiryDays,
        emailDispatched,
        emailNote,
        invitedEmail: email,
        invitedPhone: phone,
      },
      { status: 201 },
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
