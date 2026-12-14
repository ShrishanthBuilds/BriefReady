export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider: "resend" | "webhook" | "dev_console" | "none";
  error?: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    process.env.RESEND_API_KEY?.trim() ||
      process.env.EMAIL_WEBHOOK_URL?.trim() ||
      (process.env.SMTP_HOST && process.env.SMTP_USER)
  );
}

/**
 * Sends transactional email via Resend REST API, custom EMAIL_WEBHOOK_URL,
 * or logs in development mode when no external email provider is configured.
 */
export async function sendTransactionalEmail(
  input: SendEmailInput
): Promise<SendEmailResult> {
  const from =
    process.env.EMAIL_FROM?.trim() ||
    process.env.SMTP_FROM?.trim() ||
    "BriefReady <noreply@briefready.app>";

  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${resendKey}`,
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          ...(input.html ? { html: input.html } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        return {
          sent: false,
          provider: "resend",
          error: `Resend HTTP ${res.status}${body ? `: ${body.slice(0, 160)}` : ""}`,
        };
      }
      return { sent: true, provider: "resend" };
    } catch (err) {
      return {
        sent: false,
        provider: "resend",
        error: err instanceof Error ? err.message : "Resend request failed.",
      };
    }
  }

  const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from, ...input }),
      });
      if (!res.ok) {
        return {
          sent: false,
          provider: "webhook",
          error: `Email webhook HTTP ${res.status}`,
        };
      }
      return { sent: true, provider: "webhook" };
    } catch (err) {
      return {
        sent: false,
        provider: "webhook",
        error: err instanceof Error ? err.message : "Email webhook failed.",
      };
    }
  }

  if (process.env.NODE_ENV !== "production") {
    console.info(`[DEV EMAIL] To: ${input.to} | Subject: ${input.subject}\n${input.text}`);
    return { sent: true, provider: "dev_console" };
  }

  return {
    sent: false,
    provider: "none",
    error: "No outbound email provider configured (set RESEND_API_KEY or EMAIL_WEBHOOK_URL).",
  };
}
