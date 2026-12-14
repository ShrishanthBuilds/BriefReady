import { cookies } from "next/headers";
import type { PrismaClient, User, UserRole, UserSession } from "@prisma/client";
import { Clock, systemClock } from "./clock";
import { config } from "./config";
import { isEmailDeliveryConfigured, sendTransactionalEmail } from "./email";
import {
  constantTimeEqual,
  generateToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from "./crypto";

export const AUTH_COOKIE_NAME = "briefready_session";
export const CSRF_HEADER_NAME = "x-csrf-token";
const USER_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface AuthSessionContext {
  user: User;
  session: UserSession;
}

export function buildAuthCookieOptions(expiresAt: Date) {
  return {
    name: AUTH_COOKIE_NAME,
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax" as const,
    path: "/",
    expires: expiresAt,
  };
}

export function verifyOriginHeader(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    // Allow same-origin requests without Origin header only in non-browser/test calls if host matches,
    // or require Origin when present.
    const referer = request.headers.get("referer");
    if (!referer) return false;
    try {
      const refOrigin = new URL(referer).origin;
      return refOrigin === new URL(config.appUrl).origin;
    } catch {
      return false;
    }
  }
  try {
    return origin === new URL(config.appUrl).origin;
  } catch {
    return false;
  }
}

export function verifySessionCsrf(
  request: Request,
  csrfTokenHash: string
): boolean {
  const headerToken = request.headers.get(CSRF_HEADER_NAME);
  if (!headerToken) return false;
  const candidateHash = hashToken(headerToken);
  return constantTimeEqual(candidateHash, csrfTokenHash);
}

export async function createUserSession(
  db: PrismaClient,
  userId: string,
  clock: Clock = systemClock
): Promise<{
  rawToken: string;
  rawCsrfToken: string;
  session: UserSession;
}> {
  const rawToken = generateToken(32);
  const rawCsrfToken = generateToken(32);
  const expiresAt = new Date(clock.now().getTime() + USER_SESSION_TTL_MS);

  const session = await db.userSession.create({
    data: {
      userId,
      tokenHash: hashToken(rawToken),
      csrfTokenHash: hashToken(rawCsrfToken),
      expiresAt,
    },
  });

  return { rawToken, rawCsrfToken, session };
}

export async function registerUser(
  db: PrismaClient,
  input: { email: string; password: string; name?: string; role?: UserRole },
  clock: Clock = systemClock
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await db.user.findUnique({
    where: { email: normalizedEmail },
  });
  if (existing) {
    throw new AuthError("EMAIL_TAKEN", "An account with this email already exists.");
  }

  const passwordHash = hashPassword(input.password);
  const user = await db.user.create({
    data: {
      email: normalizedEmail,
      passwordHash,
      name: input.name?.trim() || null,
      role: input.role ?? "FREELANCER",
    },
  });

  const { rawToken, rawCsrfToken, session } = await createUserSession(
    db,
    user.id,
    clock
  );

  return { user, rawToken, rawCsrfToken, session };
}

export async function loginUser(
  db: PrismaClient,
  input: { email: string; password: string; previousRawToken?: string | null },
  clock: Clock = systemClock
) {
  const rawIdentifier = input.email.trim();
  const normalizedEmail = rawIdentifier.toLowerCase();

  const adminUser = process.env.ADMIN_USERNAME?.trim();
  const adminPass = process.env.ADMIN_PASSWORD;
  const isAdminLogin =
    Boolean(adminUser && adminPass) &&
    constantTimeEqual(normalizedEmail, adminUser!.toLowerCase()) &&
    constantTimeEqual(input.password, adminPass!);

  let user = await db.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (isAdminLogin) {
    if (!user) {
      user = await db.user.create({
        data: {
          email: normalizedEmail,
          name: adminUser,
          role: "ADMIN",
          passwordHash: hashPassword(input.password),
        },
      });
    } else if (user.role !== "ADMIN") {
      user = await db.user.update({
        where: { id: user.id },
        data: { role: "ADMIN" },
      });
    }
  } else if (!user || !verifyPassword(input.password, user.passwordHash)) {
    throw new AuthError("INVALID_CREDENTIALS", "Invalid email or password.");
  }

  // Session rotation: revoke any existing session cookie on login
  if (input.previousRawToken) {
    await db.userSession.updateMany({
      where: {
        tokenHash: hashToken(input.previousRawToken),
        revokedAt: null,
      },
      data: { revokedAt: clock.now() },
    });
  }

  const { rawToken, rawCsrfToken, session } = await createUserSession(
    db,
    user.id,
    clock
  );

  return { user, rawToken, rawCsrfToken, session };
}

export async function logoutSession(
  db: PrismaClient,
  rawToken: string,
  clock: Clock = systemClock
): Promise<void> {
  await db.userSession.updateMany({
    where: {
      tokenHash: hashToken(rawToken),
      revokedAt: null,
    },
    data: { revokedAt: clock.now() },
  });
}

export async function resolveUserSession(
  db: PrismaClient,
  rawToken: string | undefined | null,
  clock: Clock = systemClock
): Promise<AuthSessionContext | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const record = await db.userSession.findUnique({
    where: { tokenHash },
    include: { user: true },
  });
  if (!record) return null;
  if (record.revokedAt !== null) return null;
  if (record.expiresAt.getTime() <= clock.now().getTime()) return null;
  return { user: record.user, session: record };
}

export async function getRequestAuth(
  db: PrismaClient,
  clock: Clock = systemClock
): Promise<AuthSessionContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  return resolveUserSession(db, rawToken, clock);
}

export async function requestPasswordReset(
  db: PrismaClient,
  email: string,
  clock: Clock = systemClock
): Promise<{ ok: boolean; message: string }> {
  const hasEmail = isEmailDeliveryConfigured();
  if (!hasEmail && !config.isDevelopment) {
    return {
      ok: false,
      message:
        "Password reset email is not configured (set RESEND_API_KEY or EMAIL_WEBHOOK_URL).",
    };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) {
    return {
      ok: true,
      message: "If an account exists for that email, a reset link has been issued.",
    };
  }

  const rawToken = generateToken(32);
  const expiresAt = new Date(clock.now().getTime() + PASSWORD_RESET_TTL_MS);
  await db.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(rawToken),
      expiresAt,
    },
  });

  const resetUrl = `${config.appUrl}/reset-password/confirm?token=${rawToken}`;
  const delivery = await sendTransactionalEmail({
    to: normalizedEmail,
    subject: "Reset your BriefReady password",
    text: `Reset your BriefReady password using this link (expires in 1 hour):\n${resetUrl}`,
    html: `<p>Reset your BriefReady password using this link (expires in 1 hour):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
  });
  if (!delivery.sent && !config.isDevelopment) {
    return {
      ok: false,
      message: delivery.error || "Could not send password reset email.",
    };
  }

  return {
    ok: true,
    message: "If an account exists for that email, a reset link has been issued.",
  };
}

export async function loginOrRegisterGoogleUser(
  db: PrismaClient,
  input: {
    googleId: string;
    email: string;
    name?: string | null;
    role: UserRole;
  },
  clock: Clock = systemClock
) {
  const normalizedEmail = input.email.trim().toLowerCase();
  let user = await db.user.findFirst({
    where: {
      OR: [{ googleId: input.googleId }, { email: normalizedEmail }],
    },
  });

  if (!user) {
    user = await db.user.create({
      data: {
        email: normalizedEmail,
        googleId: input.googleId,
        name: input.name?.trim() || null,
        role: input.role,
        passwordHash: hashPassword(generateToken(32)),
      },
    });
  } else if (!user.googleId) {
    user = await db.user.update({
      where: { id: user.id },
      data: {
        googleId: input.googleId,
        name: user.name || input.name?.trim() || null,
      },
    });
  }

  const { rawToken, rawCsrfToken, session } = await createUserSession(
    db,
    user.id,
    clock
  );

  return { user, rawToken, rawCsrfToken, session };
}

export class AuthError extends Error {
  constructor(
    public readonly code: "EMAIL_TAKEN" | "INVALID_CREDENTIALS" | "UNAUTHORIZED" | "CSRF_INVALID",
    message: string
  ) {
    super(message);
    this.name = "AuthError";
  }
}
