// Vonage Verify v2 over plain fetch with Basic auth: https://developer.vonage.com/en/api/verify.v2
const base = () => process.env.VONAGE_BASE_URL || "https://api.nexmo.com";

function auth() {
  const { VONAGE_API_KEY: key, VONAGE_API_SECRET: secret } = process.env;
  if (!key || !secret) throw new Error("VONAGE_API_KEY and VONAGE_API_SECRET must be set in .env");
  return "Basic " + Buffer.from(`${key}:${secret}`).toString("base64");
}

async function call(method, path, body) {
  const res = await fetch(base() + path, {
    method,
    headers: { Authorization: auth(), "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// Vonage wants E.164 digits with no "+" or "00" in front.
export function normalisePhone(raw) {
  const digits = String(raw ?? "").replace(/[\s()-]/g, "").replace(/^(\+|00)/, "");
  return /^\d{8,15}$/.test(digits) ? digits : null;
}

export async function startVerification(phone) {
  const r = await call("POST", "/v2/verify", {
    brand: "Body Explained",
    code_length: 6, // (D-011)
    workflow: [{ channel: "sms", to: phone }],
  });
  if (r.status !== 202) throw new Error(`Vonage start failed: ${r.status} ${r.body?.title ?? ""}`);
  return r.body.request_id;
}

// "ok", "wrong" (try again), or "expired" (too many tries, timed out or unknown: send a new code).
export async function checkCode(requestId, code) {
  const r = await call("POST", `/v2/verify/${requestId}`, { code });
  if (r.status === 200 && r.body?.status === "completed") return "ok";
  if (r.status === 400) return "wrong";
  if ([404, 409, 410].includes(r.status)) return "expired";
  throw new Error(`Vonage check failed: ${r.status} ${r.body?.title ?? ""}`);
}

// A resend would otherwise hit Vonage's "concurrent" error for the same number.
export async function cancelVerification(requestId) {
  await call("DELETE", `/v2/verify/${requestId}`).catch(() => {});
}
