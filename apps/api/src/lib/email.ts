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

// Rider and merchant reset screens accept an OTP rather than a reset link.
// Keep the validity text aligned with the 15-minute challenge in the API.
export async function sendPartnerPasswordResetOtp(
  email: string, role: "rider" | "merchant", code: string,
): Promise<void> {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid password reset code format");
  if (role !== "rider" && role !== "merchant") throw new Error("Invalid partner role");
  const account = role === "rider" ? "Rider" : "Merchant";
  const text = `Reset your OMINO ${account} password. Enter this code in the OMINO ${account} app or website: ${code}. Valid for 15 minutes. Never share this code, including with OMINO support. If you did not request this reset, ignore this email.`;
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#eff3f2;font-family:Arial,sans-serif;color:#172936;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eff3f2;">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
<tr><td style="background:#172936;padding:28px;color:#ffffff;">
<div style="font-size:26px;font-weight:bold;letter-spacing:1px;">OMINO<span style="color:#67d889;">.</span></div>
<p style="margin:10px 0 0;color:#bed4d1;font-size:13px;">Everyday essentials, closer to you.</p>
</td></tr>
<tr><td style="padding:30px 28px;">
<p style="color:#16734b;font-size:12px;font-weight:bold;letter-spacing:1px;margin:0 0 16px;">ACCOUNT SECURITY &middot; ${account.toUpperCase()}</p>
<h1 style="font-size:24px;line-height:1.25;margin:0 0 18px;">Reset your password</h1>
<p style="font-size:15px;line-height:1.7;color:#4c606e;">We received a request to reset your OMINO ${account} account password. Enter the verification code below in the OMINO ${account} app or website.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eaf7ef;border:1px solid #bfe7ca;border-radius:12px;">
<tr><td align="center" style="padding:24px 12px;">
<p style="margin:0 0 14px;color:#16734b;font-size:12px;font-weight:bold;">YOUR PASSWORD RESET CODE</p>
<div style="font-size:30px;letter-spacing:6px;font-weight:bold;color:#172936;">${code}</div>
<p style="margin:18px 0 0;font-size:13px;color:#4c606e;">Valid for 15 minutes</p>
</td></tr>
</table>
<p style="font-size:14px;line-height:1.7;color:#4c606e;margin:24px 0 0;">Never share this code with anyone, including OMINO support. If you didn't request this reset, you can ignore this email.</p>
</td></tr>
<tr><td style="padding:24px 28px;background:#f4f7f6;border-top:1px solid #dbe4e0;font-size:12px;line-height:1.7;color:#4c606e;"><strong style="color:#172936;">OMINO Services</strong><br>Automated security notification</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  await sendEmail({
    to: email,
    subject: `Your OMINO ${account} password reset code`,
    text,
    html,
  });
}
