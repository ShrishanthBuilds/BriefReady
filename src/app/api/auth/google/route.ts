import { NextResponse } from "next/server";
import { generateToken } from "@/lib/crypto";
import { config } from "@/lib/config";

export async function GET(request: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    `${config.appUrl}/api/auth/google/callback`;

  if (!clientId) {
    return NextResponse.redirect(
      new URL("/login?error=google_not_configured", config.appUrl)
    );
  }

  const url = new URL(request.url);
  const roleParam = url.searchParams.get("role");
  const role = roleParam === "CLIENT" ? "CLIENT" : "FREELANCER";

  const state = generateToken(32);
  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("prompt", "select_account");

  const response = NextResponse.redirect(authUrl.toString());
  const payload = JSON.stringify({ state, role });
  response.cookies.set({
    name: "briefready_oauth_state",
    value: Buffer.from(payload, "utf8").toString("base64url"),
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return response;
}
