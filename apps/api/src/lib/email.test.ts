import assert from "node:assert/strict";
import { test } from "node:test";
import { sendPartnerPasswordResetOtp, sendVerificationOtp, sendPasswordReset } from "./email";

test("Resend sends the expected template variables and branded partner reset OTPs", async () => {
  const envKeys = ["RESEND_API_KEY", "EMAIL_FROM", "RESEND_OTP_TEMPLATE", "RESEND_RESET_TEMPLATE", "NODE_ENV"] as const;
  const saved = new Map(envKeys.map((key) => [key, process.env[key]] as const));
  const originalFetch = globalThis.fetch;
  const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  try {
    process.env.RESEND_API_KEY = "fixture-only";
    process.env.EMAIL_FROM = "OMINO <support@example.test>";
    delete process.env.RESEND_OTP_TEMPLATE;
    delete process.env.RESEND_RESET_TEMPLATE;
    process.env.NODE_ENV = "production";
    globalThis.fetch = async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)),
      });
      return Response.json({ id: "fixture-id" });
    };
    await sendVerificationOtp("recipient@example.test", "012345");
    await sendPasswordReset("recipient@example.test", "https://shop.example.test/reset-password?token=fixture");
    await sendPartnerPasswordResetOtp("recipient@example.test", "rider", "012345");
    await sendPartnerPasswordResetOtp("recipient@example.test", "merchant", "009876");
    assert.equal(requests.length, 4);
    for (const request of requests) {
      assert.equal(request.url, "https://api.resend.com/emails");
      assert.equal(request.headers.get("authorization"), "Bearer fixture-only");
      assert.equal(request.body.from, "OMINO <support@example.test>");
      assert.deepEqual(request.body.to, ["recipient@example.test"]);
    }
    assert.deepEqual(requests[0].body.template, { id: "account-verification", variables: { OTP: "012345" } });
    assert.deepEqual(requests[1].body.template, {
      id: "password-reset", variables: { RESET_URL: "https://shop.example.test/reset-password?token=fixture" },
    });
    assert.equal(requests[0].body.text, undefined);
    assert.equal(requests[1].body.html, undefined);
    for (const [index, role, code] of [[2, "Rider", "012345"], [3, "Merchant", "009876"]] as const) {
      const body = requests[index].body;
      assert.equal(body.template, undefined);
      assert.equal(body.subject, `Your OMINO ${role} password reset code`);
      for (const format of [body.text, body.html]) {
        assert.equal(typeof format, "string");
        assert.match(String(format), new RegExp(code));
        assert.match(String(format), /15 minutes/);
        assert.match(String(format), new RegExp(`OMINO ${role}`));
        assert.match(String(format), /Never share this code/);
      }
      assert.match(String(body.html), /YOUR PASSWORD RESET CODE/);
      assert.doesNotMatch(String(body.html), /RESET_URL|\{\{OTP\}\}/);
    }

    process.env.RESEND_OTP_TEMPLATE = "custom-template";
    await sendVerificationOtp("recipient@example.test", "012345");
    assert.deepEqual(requests[4].body.template, { id: "custom-template", variables: { OTP: "012345" } });

    await assert.rejects(sendVerificationOtp("recipient@example.test", "123"), /Invalid verification code format/);
    await assert.rejects(sendPasswordReset("recipient@example.test", "http://shop.example.test/reset"), /HTTPS/);
    await assert.rejects(sendPartnerPasswordResetOtp("recipient@example.test", "rider", "<script>"), /Invalid password reset code format/);
    assert.equal(requests.length, 5);

    globalThis.fetch = async () => new Response("sensitive provider body", {status: 403});
    await assert.rejects(sendVerificationOtp("recipient@example.test", "012345"),
      {message: "Resend email send failed with status 403"});
    globalThis.fetch = async () => { throw new Error("private details"); };
    await assert.rejects(sendVerificationOtp("recipient@example.test", "012345"), {message: "Resend email request failed"});
    globalThis.fetch = async () => Response.json({});
    await assert.rejects(sendVerificationOtp("recipient@example.test", "012345"), {message: "Resend email response invalid"});
    delete process.env.RESEND_API_KEY;
    await assert.rejects(sendVerificationOtp("recipient@example.test", "012345"), {message: "Resend email is not configured"});
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
