export const MIN_PASSWORD_LENGTH = 8;
export const passwordHint = `Use at least ${MIN_PASSWORD_LENGTH} characters, including a number and a symbol (like ! or #).`;

// Check new passwords only. Existing accounts must still be able to sign in.
export function passwordError(value) {
  if (typeof value !== "string") return passwordHint;
  if (new TextEncoder().encode(value).length > 72)
    return "Password must be at most 72 bytes.";
  if (Array.from(value.trim()).length < MIN_PASSWORD_LENGTH)
    return passwordHint;
  if (!/\p{Nd}/u.test(value))
    return "Add at least one number to your password.";
  if (!/[\p{P}\p{S}]/u.test(value))
    return "Add at least one symbol, like ! or #.";
  return null;
}
