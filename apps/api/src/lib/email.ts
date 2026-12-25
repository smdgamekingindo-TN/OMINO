import { Buffer } from "node:buffer";

type GmailTokenResponse = {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

let cachedAccessToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  const clientId = process.env.GMAIL_CLIENT_ID?.trim();
  const clientSecret = process.env.GMAIL_CLIENT_SECRET?.trim();
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN?.trim();

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Gmail API is not configured");
  }

  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.value;
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    signal: AbortSignal.timeout(8_000),
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  const payload = (await response.json()) as GmailTokenResponse;
  if (!response.ok || !payload.access_token) {
    cachedAccessToken = null;
    throw new Error("Unable to authenticate with Gmail API");
  }

  cachedAccessToken = {
    value: payload.access_token,
    expiresAt: Date.now() + (payload.expires_in ?? 3600) * 1000,
  };
  return payload.access_token;
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

function encodeBase64Url(value: string): string {
  return Buffer.from(value, "utf8")
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<void> {
  const from = process.env.GMAIL_FROM_EMAIL?.trim();
  if (!from) throw new Error("Gmail sender address is not configured");

  const safeTo = input.to.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeTo)) {
    throw new Error("Invalid recipient email address");
  }

  const crlf = "\r\n";
  const boundary = `omino-${crypto.randomUUID()}`;
  const headers = [
    `From: ${from}`,
    `To: ${safeTo}`,
    `Subject: ${encodeHeader(input.subject)}`,
    "MIME-Version: 1.0",
    input.html ? `Content-Type: multipart/alternative; boundary="${boundary}"` : "Content-Type: text/plain; charset=UTF-8",
  ];

  const encodeMimePart = (value: string) =>
    Buffer.from(value, "utf8").toString("base64").match(/.{1,76}/g)?.join(crlf) ?? "";

  const body = input.html
    ? [
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimePart(input.text),
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimePart(input.html),
        `--${boundary}--`,
        "",
      ].join(crlf)
    : [
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimePart(input.text),
      ].join(crlf);

  // RFC 5322 requires a real CRLF-CRLF separator between headers and body.
  const raw = encodeBase64Url(`${headers.join(crlf)}${crlf}${crlf}${body}`);
  const accessToken = await getAccessToken();
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    signal: AbortSignal.timeout(12_000),
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });

  if (!response.ok) {
    const providerError = await response.text().catch(() => "");
    cachedAccessToken = null;
    // Keep provider diagnostics bounded and avoid logging message contents or credentials.
    const detail = providerError.slice(0, 500);
    throw new Error(`Gmail API send failed with status ${response.status}${detail ? `: ${detail}` : ""}`);
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function emailLayout(content: string, preview: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>OMINO</title>
</head>
<body style="margin:0;padding:0;background:#f3f5f7;font-family:Arial,Helvetica,sans-serif;color:#17212b;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preview)}</div>
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f3f5f7;padding:36px 12px;">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:100%;max-width:600px;border-collapse:separate;border-spacing:0;">
        <tr><td style="background:#111a22;padding:25px 32px;border-radius:14px 14px 0 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
            <td style="font-size:25px;line-height:30px;font-weight:800;letter-spacing:2px;color:#ffffff;">
              <span style="display:inline-block;background:#f2c94c;color:#111a22;padding:3px 7px;border-radius:7px;margin-right:8px;">O</span>OMINO
            </td>
            <td align="right" style="font-size:11px;letter-spacing:1.5px;color:#b7c1ca;text-transform:uppercase;">Everyday, made easier</td>
          </tr></table>
        </td></tr>
        <tr><td style="background:#ffffff;padding:38px 36px 34px;border-left:1px solid #e7ebef;border-right:1px solid #e7ebef;">
          ${content}
        </td></tr>
        <tr><td style="background:#f9fafb;padding:22px 32px;border:1px solid #e7ebef;border-top:0;border-radius:0 0 14px 14px;">
          <p style="margin:0 0 8px;color:#536170;font-size:12px;line-height:19px;">This is an automated message from OMINO. Please do not reply to this email.</p>
          <p style="margin:0;color:#89939e;font-size:11px;line-height:18px;">© ${new Date().getFullYear()} OMINO. All rights reserved.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export async function sendVerificationOtp(email: string, code: string): Promise<void> {
  const html = emailLayout(`
    <p style="margin:0 0 10px;color:#008b63;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Email verification</p>
    <h1 style="margin:0 0 14px;color:#17212b;font-size:27px;line-height:35px;">Welcome to OMINO.</h1>
    <p style="margin:0 0 25px;color:#536170;font-size:15px;line-height:25px;">Thanks for creating an account. Use the verification code below to confirm your email address and finish setting up your account.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;background:#fffaf0;border:1px solid #f0dfaa;border-radius:12px;">
      <tr><td align="center" style="padding:22px 16px;">
        <p style="margin:0 0 9px;color:#7b6a3d;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Your verification code</p>
        <p style="margin:0;color:#17212b;font-size:34px;line-height:42px;font-weight:800;letter-spacing:9px;">${escapeHtml(code)}</p>
        <p style="margin:10px 0 0;color:#7b6a3d;font-size:12px;">Expires in 5 minutes</p>
      </td></tr>
    </table>
    <p style="margin:0 0 12px;color:#536170;font-size:13px;line-height:22px;">For your security, never share this code with anyone. OMINO support will never ask you for it.</p>
    <p style="margin:0;color:#89939e;font-size:12px;line-height:20px;">If you didn't create an OMINO account, you can safely ignore this email.</p>
  `, "Your OMINO verification code. It expires in 5 minutes.");
  await sendEmail({
    to: email,
    subject: "Your OMINO verification code",
    text: [
      "Welcome to OMINO.",
      "",
      `Your verification code is: ${code}`,
      "This code expires in 5 minutes.",
      "",
      "For your security, never share this code with anyone. OMINO support will never ask you for it.",
      "If you didn't create an OMINO account, you can safely ignore this email.",
    ].join("\\n"),
    html,
  });
}

export async function sendPasswordReset(email: string, resetUrl: string): Promise<void> {
  const safeUrl = new URL(resetUrl);
  if (safeUrl.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("Password reset URL must use HTTPS");
  }
  const escapedUrl = escapeHtml(safeUrl.toString());
  const html = emailLayout(`
    <p style="margin:0 0 10px;color:#008b63;font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">Account security</p>
    <h1 style="margin:0 0 14px;color:#17212b;font-size:27px;line-height:35px;">Reset your password.</h1>
    <p style="margin:0 0 25px;color:#536170;font-size:15px;line-height:25px;">We received a request to reset the password for your OMINO account. Use the secure button below to choose a new password.</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 25px;"><tr><td align="center" bgcolor="#008b63" style="border-radius:8px;">
      <a href="${escapedUrl}" style="display:inline-block;padding:14px 25px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;border-radius:8px;">Reset password</a>
    </td></tr></table>
    <p style="margin:0 0 10px;color:#536170;font-size:13px;line-height:22px;">This link expires in 15 minutes and can only be used once.</p>
    <p style="margin:0 0 8px;color:#536170;font-size:12px;line-height:20px;">If the button doesn't work, copy and paste this address into your browser:</p>
    <p style="margin:0 0 22px;word-break:break-all;color:#008b63;font-size:12px;line-height:20px;">${escapedUrl}</p>
    <div style="padding:14px 16px;background:#f5f7f8;border-radius:8px;">
      <p style="margin:0;color:#536170;font-size:12px;line-height:20px;">Didn't request a password reset? You can ignore this email. Your password will remain unchanged. Never share this link with anyone.</p>
    </div>
  `, "A secure link to reset your OMINO account password.");
  await sendEmail({
    to: email,
    subject: "Reset your OMINO password",
    text: [
      "Reset your OMINO password",
      "",
      "We received a request to reset the password for your OMINO account.",
      `Reset your password: ${safeUrl.toString()}`,
      "",
      "This link expires in 15 minutes and can only be used once.",
      "If you didn't request this, ignore this email. Your password will remain unchanged.",
    ].join("\\n"),
    html,
  });
}
