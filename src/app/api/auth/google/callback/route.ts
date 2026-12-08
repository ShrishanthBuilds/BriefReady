import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  buildAuthCookieOptions,
  loginOrRegisterGoogleUser,
} from "@/lib/auth";
import { config } from "@/lib/config";
import { constantTimeEqual } from "@/lib/crypto";
import { prisma } from "@/lib/db";

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    `${config.appUrl}/api/auth/google/callback`;

  if (!clientId || !clientSecret) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", config.appUrl)
    );
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  const cookieStore = await cookies();
  const stateCookie = cookieStore.get("briefready_oauth_state")?.value;

  if (!code || !state || !stateCookie) {
    return NextResponse.redirect(
      new URL("/login?error=google_oauth_failed", config.appUrl)
    );
  }

  let expectedState = "";
  let role: "FREELANCER" | "CLIENT" = "FREELANCER";
  try {
    const parsed = JSON.parse(
      Buffer.from(stateCookie, "base64url").toString("utf8")
    ) as { state?: string; role?: string };
    expectedState = parsed.state ?? "";
    role = parsed.role === "CLIENT" ? "CLIENT" : "FREELANCER";
  } catch {
    return NextResponse.redirect(
      new URL("/login?error=google_oauth_failed", config.appUrl)
    );
  }

  if (!expectedState || !constantTimeEqual(state, expectedState)) {
    return NextResponse.redirect(
      new URL("/login?error=google_state_mismatch", config.appUrl)
    );
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      return NextResponse.redirect(
        new URL("/login?error=google_token_error", config.appUrl)
      );
    }

    const tokens = (await tokenRes.json()) as { access_token?: string };
    if (!tokens.access_token) {
      return NextResponse.redirect(
        new URL("/login?error=google_token_error", config.appUrl)
      );
    }

    const userRes = await fetch(
      "https://www.googleapis.com/oauth2/v3/userinfo",
      {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      }
    );
    if (!userRes.ok) {
      return NextResponse.redirect(
        new URL("/login?error=google_profile_error", config.appUrl)
      );
    }

    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (!profile.sub || !profile.email || profile.email_verified === false) {
      return NextResponse.redirect(
        new URL("/login?error=google_unverified_email", config.appUrl)
      );
    }

    const { user, rawToken, rawCsrfToken, session } =
      await loginOrRegisterGoogleUser(prisma, {
        googleId: profile.sub,
        email: profile.email,
        name: profile.name,
        role,
      });

    const targetPath = user.role === "CLIENT" ? "/projects/new" : "/dashboard";
    const response = NextResponse.redirect(new URL(targetPath, config.appUrl));
    response.cookies.delete("briefready_oauth_state");
    response.cookies.set({
      ...buildAuthCookieOptions(session.expiresAt),
      value: rawToken,
    });
    response.cookies.set({
      name: "briefready_csrf_cookie",
      value: rawCsrfToken,
      httpOnly: false,
      secure: config.isProduction,
      sameSite: "lax",
      path: "/",
      expires: session.expiresAt,
    });
    return response;
  } catch {
    return NextResponse.redirect(
      new URL("/login?error=google_oauth_failed", config.appUrl)
    );
  }
}
