type Template = { id: string; variables: Record<string, string> };
type MailContent =
  | { template: Template; text?: never; html?: never }
  | { template?: never; text: string; html?: string };

export async function sendEmail(input: {
  to: string;
  subject: string;
} & MailContent): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) throw new Error("Resend email is not configured");

  const to = input.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new Error("Invalid recipient email address");
  }
  const content = input.template
    ? { template: input.template }
    : { text: input.text, ...(input.html ? { html: input.html } : {}) };

  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject: input.subject, ...content }),
    });
  } catch {
    throw new Error("Resend email request failed");
  }
  if (!response.ok) {
    // Do not expose provider response bodies, recipient addresses, tokens, or OTPs.
    throw new Error(`Resend email send failed with status ${response.status}`);
  }
  const result = await response.json().catch(() => null) as { id?: unknown } | null;
  if (typeof result?.id !== "string" || !result.id.trim()) {
    throw new Error("Resend email response invalid");
  }
}

export async function sendVerificationOtp(email: string, code: string): Promise<void> {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid verification code format");
  await sendEmail({
    to: email,
    subject: "Your OMINO verification code",
    template: {
      id: process.env.RESEND_OTP_TEMPLATE?.trim() || "account-verification",
      variables: { OTP: code },
    },
  });
}

export async function sendPasswordReset(email: string, resetUrl: string): Promise<void> {
  const safeUrl = new URL(resetUrl);
  if (safeUrl.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("Password reset URL must use HTTPS");
  }
  await sendEmail({
    to: email,
    subject: "Reset your OMINO password",
    template: {
      id: process.env.RESEND_RESET_TEMPLATE?.trim() || "password-reset",
      variables: { RESET_URL: safeUrl.toString() },
    },
  });
}
