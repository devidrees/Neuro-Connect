import { createHmac, randomBytes } from "node:crypto";

// Only allow an owner's production Apps Script deployment, never a caller-supplied URL.
export function createEmailSender(request = fetch, env = process.env) {
  const url = env.OTP_SCRIPT_URL?.trim();
  const key = env.OTP_MAIL_KEY?.trim();
  if (
    !url ||
    !/^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(
      url,
    ) ||
    !key ||
    !/^[a-f0-9]{64}$/.test(key)
  )
    return null;

  return async (email, code) => {
    const payload = JSON.stringify({
      purpose: "neuro-connect-password-reset",
      email,
      code,
      issued: Date.now(),
      nonce: randomBytes(16).toString("hex"),
    });
    const signature = createHmac("sha256", key)
      .update(payload)
      .digest("base64");
    const signal = AbortSignal.timeout(15000);
    let response = await request(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload, signature }),
      signal,
      redirect: "manual",
    });

    // ContentService redirects to a temporary result URL. Fetch only the
    // response, without ever reposting the signed message to a redirect.
    if ([302, 303].includes(response.status)) {
      const destination = new URL(response.headers.get("location"));
      if (
        destination.origin !== "https://script.googleusercontent.com" ||
        destination.username ||
        destination.password
      )
        throw new Error("Unexpected mail response");
      response = await request(destination.href, {
        method: "GET",
        signal,
        redirect: "error",
      });
    }
    if (response.status !== 200 || (await response.json()).accepted !== true)
      throw new Error("Email delivery rejected");
  };
}
