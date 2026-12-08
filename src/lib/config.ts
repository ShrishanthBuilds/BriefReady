function parsePositiveInt(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export const config = {
  get appUrl(): string {
    return process.env.APP_URL || "http://localhost:3000";
  },
  get trustedProxyHeader(): string {
    return (process.env.TRUSTED_PROXY_HEADER || "x-forwarded-for").toLowerCase();
  },
  get rateLimitSalt(): string {
    return process.env.RATE_LIMIT_SALT || "briefready-dev-rate-limit-salt";
  },
  get maxRequestLength(): number {
    return parsePositiveInt(process.env.MAX_REQUEST_LENGTH, 20000);
  },
  get maxAnswerLength(): number {
    return parsePositiveInt(process.env.MAX_ANSWER_LENGTH, 5000);
  },
  get maxQuestionsPerRound(): number {
    return parsePositiveInt(process.env.MAX_QUESTIONS_PER_ROUND, 6);
  },
  get analysisLockTimeoutMs(): number {
    return parsePositiveInt(process.env.ANALYSIS_LOCK_TIMEOUT_MS, 10 * 60 * 1000);
  },
  get holdReminderDays(): number {
    return parsePositiveInt(process.env.HOLD_REMINDER_DAYS, 2);
  },
  get clientLinkDefaultExpiryHours(): number {
    return parsePositiveInt(process.env.CLIENT_LINK_DEFAULT_EXPIRY_HOURS, 168);
  },
  get isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
  get isDevelopment(): boolean {
    return process.env.NODE_ENV === "development";
  },
};
