export function createEmailSender(request = fetch) {
  const key = process.env.BREVO_API_KEY?.trim();
  const sender = process.env.EMAIL_FROM?.trim();
  if (!key || !sender || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(sender))
    return null;

  return async (email, code) => {
    const response = await request("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": key,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        sender: { name: "Neuro Connect", email: sender },
        to: [{ email }],
        subject: "Your Neuro Connect password reset code",
        textContent: [
          "Use this one-time code to reset your Neuro Connect password:",
          code,
          "It expires in 10 minutes. Do not share it with anyone.",
          "If you didn't request a reset, you can ignore this email.",
        ].join("\n\n"),
      }),
    });
    if (response.status !== 201) {
      throw new Error("Email provider rejected delivery");
    }
  };
}
