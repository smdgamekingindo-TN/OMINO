import { createHmac, timingSafeEqual } from "node:crypto";

export function razorpayCredentials() {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
  return { keyId, keySecret, configured: Boolean(keyId && keySecret) };
}

export async function createRazorpayOrder(
  amountPaise: number,
  receipt: string,
): Promise<{ id: string; amount: number; currency: string; keyId: string }> {
  const { keyId, keySecret } = razorpayCredentials();
  if (!keyId || !keySecret) {
    throw Object.assign(
      new Error("Razorpay payment gateway is not configured"),
      { status: 503 },
    );
  }

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: "INR",
      receipt: receipt.slice(0, 40),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    amount?: number;
    currency?: string;
    error?: { description?: string };
  };

  if (!res.ok || !data.id) {
    throw Object.assign(
      new Error(data.error?.description ?? "Payment gateway error"),
      { status: 502 },
    );
  }

  return {
    id: data.id,
    amount: data.amount ?? amountPaise,
    currency: data.currency ?? "INR",
    keyId,
  };
}

export function verifyRazorpaySignature(
  orderId: string,
  paymentId: string,
  signature: string,
): boolean {
  const { keySecret } = razorpayCredentials();
  if (!keySecret) return false;
  const expected = createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyRazorpayWebhook(
  rawBody: string,
  signature: string | undefined,
): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}


export type RazorpayPayment = {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  captured: boolean;
};

export async function fetchRazorpayPayment(paymentId: string): Promise<RazorpayPayment> {
  const { keyId, keySecret } = razorpayCredentials();
  if (!keyId || !keySecret) {
    throw Object.assign(new Error("Razorpay payment gateway is not configured"), { status: 503 });
  }
  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
    {
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      },
    },
  );
  const data = (await response.json().catch(() => ({}))) as Partial<RazorpayPayment> & {
    error?: { description?: string };
  };
  if (!response.ok || !data.id) {
    throw Object.assign(new Error(data.error?.description ?? "Unable to verify payment with Razorpay"), { status: 502 });
  }
  return data as RazorpayPayment;
}


export type RazorpayRefund = {
  id: string;
  payment_id: string;
  amount: number;
  currency: string;
  status: "pending" | "processed" | "failed" | string;
  created_at?: number;
};

export async function createRazorpayRefund(
  paymentId: string,
  amountPaise: number,
  idempotencyKey: string,
): Promise<RazorpayRefund> {
  const { keyId, keySecret } = razorpayCredentials();
  if (!keyId || !keySecret) {
    throw Object.assign(new Error("Razorpay payment gateway is not configured"), { status: 503 });
  }
  const response = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}/refund`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
        "X-Refund-Idempotency": idempotencyKey,
      },
      body: JSON.stringify({ amount: amountPaise, speed: "normal" }),
    },
  );
  const data = (await response.json().catch(() => ({}))) as Partial<RazorpayRefund> & {
    error?: { description?: string };
  };
  if (!response.ok || !data.id || !data.payment_id) {
    throw Object.assign(
      new Error(data.error?.description ?? "Unable to create refund with Razorpay"),
      { status: response.status === 409 ? 409 : 502 },
    );
  }
  return data as RazorpayRefund;
}

export async function fetchRazorpayRefund(refundId: string): Promise<RazorpayRefund> {
  const { keyId, keySecret } = razorpayCredentials();
  if (!keyId || !keySecret) {
    throw Object.assign(new Error("Razorpay payment gateway is not configured"), { status: 503 });
  }
  const response = await fetch(
    `https://api.razorpay.com/v1/refunds/${encodeURIComponent(refundId)}`,
    {
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
      },
    },
  );
  const data = (await response.json().catch(() => ({}))) as Partial<RazorpayRefund> & {
    error?: { description?: string };
  };
  if (!response.ok || !data.id || !data.payment_id) {
    throw Object.assign(new Error(data.error?.description ?? "Unable to verify refund with Razorpay"), { status: 502 });
  }
  return data as RazorpayRefund;
}
