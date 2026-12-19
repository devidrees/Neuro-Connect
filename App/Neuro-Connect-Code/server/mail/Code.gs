// Run initializeMail once in the owner's Google Apps Script editor.
// The only email permission used is script.send_mail.
function initializeMail() {
  MailApp.getRemainingDailyQuota();
  const properties = PropertiesService.getScriptProperties();
  if (!properties.getProperty("OTP_MAIL_KEY")) {
    const key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    properties.setProperty("OTP_MAIL_KEY", key);
  }
}

function doPost(e) {
  let accepted = false;
  try {
    const body = e.postData.contents;
    if (body.length <= 2048) accepted = sendReset_(JSON.parse(body));
  } catch {
    // Do not include requests, recipient addresses, or Google errors in logs or replies.
  }
  return ContentService.createTextOutput(JSON.stringify({ accepted }))
    .setMimeType(ContentService.MimeType.JSON);
}

function sendReset_({ payload, signature }) {
  if (typeof payload !== "string" || typeof signature !== "string") return false;
  const properties = PropertiesService.getScriptProperties();
  const key = properties.getProperty("OTP_MAIL_KEY");
  if (!key || !/^[a-f0-9]{64}$/.test(key)) return false;
  const expected = Utilities.base64Encode(
    Utilities.computeHmacSha256Signature(payload, key, Utilities.Charset.UTF_8)
  );
  if (signature.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++)
    difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  if (difference !== 0) return false;

  const { purpose, email, code, issued, nonce } = JSON.parse(payload);
  if (
    purpose !== "neuro-connect-password-reset" ||
    typeof email !== "string" || email.length > 254 ||
    !/^[^\s@,;<>\x00-\x1f]+@[^\s@,;<>\x00-\x1f]+\.[^\s@,;<>\x00-\x1f]+$/.test(email) ||
    typeof code !== "string" || !/^\d{6}$/.test(code) ||
    typeof nonce !== "string" || !/^[a-f0-9]{32}$/.test(nonce) ||
    !Number.isSafeInteger(issued) || Math.abs(Date.now() - issued) > 60000
  ) return false;

  // Hold the lock for the replay check only. Store no code or email address.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return false;
  try {
    const now = Date.now();
    const seen = JSON.parse(properties.getProperty("OTP_RECENT") || "{}");
    for (const id of Object.keys(seen)) if (seen[id] < now) delete seen[id];
    if (seen[nonce] || issued + 60000 < now || Object.keys(seen).length >= 100)
      return false;
    seen[nonce] = issued + 60000;
    properties.setProperty("OTP_RECENT", JSON.stringify(seen));
  } finally {
    lock.releaseLock();
  }

  if (MailApp.getRemainingDailyQuota() < 1) return false;
  MailApp.sendEmail({
    to: email,
    name: "Neuro Connect",
    subject: "Your Neuro Connect password reset code",
    body: [
      "Use this one-time code to reset your Neuro Connect password.",
      code,
      "It expires in 10 minutes. Do not share it with anyone.",
      "If you didn't request a reset, you can ignore this email.",
    ].join("\n\n"),
  });
  return true;
}
