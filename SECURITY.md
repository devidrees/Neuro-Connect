# Security notes

## Required credential rotation

The original public repository contained a MongoDB Atlas URI in server/server.js, a Gemini API key in client/src/pages/AIChat.jsx, and a shared literal JWT signing secret in the authentication and Socket.IO code. The previous seed script and documentation also advertised fixed account passwords.

Treat all of these as compromised. Revoke the old Gemini key, replace the Atlas database user's password or create a new restricted database user, and generate a new random JWT_SECRET. Reset or disable any accounts created with the old seed passwords and invalidate old sessions. Review provider access logs for misuse. No exposed credential was used to connect to a database or an AI provider during this work.

Removing values from the new branch does not remove them from Git history, the existing main branch, forks or caches. Rotate credentials even if history is later cleaned. No history rewrite or force push was performed.

## Private files and identity

The old public upload mount exposed chat attachments and doctor verification documents. Runtime upload artifacts are now excluded from Git and deployment; their local copies are retained. Six previously tracked upload artifacts were removed from the branch index. The original README screenshots and all Images assets are preserved.

Existing public history can still contain those upload artifacts and screenshots. The owner should review their contents for personal data and decide whether repository-history cleanup and provider cache removal are required. This work does not claim that historical exposure has been erased.

New files are stored in the MongoDB uploads collection, never in a public static directory. Requests to /api/files/:id require a valid JWT and an authorization check. Chat files require session membership. Verification documents require their owner or the administrator. Authenticated users can view post images. The browser retrieves protected bytes with its session cookie and displays temporary blob URLs.

Anonymous sessions redact student identity from doctor-facing API and Socket.IO payloads. Students can still identify themselves through message text or file names, and application operators with database access retain the underlying account references. This is an alias feature, not anonymity from the database operator.

## Sign-in and administrator setup

The server reserves the normalized ADMIN_EMAIL address. Public registration cannot create an administrator or claim that address. A partial unique index limits the database to one administrator. Login and every authenticated request check the current role and configured address.

For first sign-in, generate 32 cryptographically random bytes as lowercase hex. Set ADMIN_SETUP_HASH to the SHA-256 hex digest of the normalized address, a colon and that code. Set ADMIN_SETUP_EXPIRES_AT to a short UTC deadline. To transfer an existing demo admin, set ADMIN_MIGRATE_FROM to its exact email. The server replaces its password and disables the account until activation. It refuses to promote a public account. Provide the owner a private /admin/setup link with the code in the URL fragment over a trusted channel. Anyone with the unused link and address can activate the account. This flow relies on private delivery of the link for identity verification.

The setup form removes the fragment from browser history and accepts one new password. Activation consumes the invitation atomically. Reissuing an expired invitation for a pending account requires a new digest and deadline. After activation, the owner signs in at /login. Keep ADMIN_EMAIL configured. Setup variables can be removed after activation.

The server issues signed JWTs in HttpOnly, SameSite=Strict cookies with Secure and the __Host- prefix in production. Administrator sessions last 30 minutes and other sessions last two hours. API and Socket.IO access checks require valid issuer, audience, subject, expiration, role and an active login record. Logout removes that record and disconnects the session's sockets. Key rotation invalidates all sessions.

## Password recovery

Choose **Forgot password?** on the sign-in page and enter the account email. Use the latest six-digit code from that inbox to set a new password. Codes expire after ten minutes or five attempts. A new code replaces the old one after a one-minute resend delay. A successful reset signs the account out on every device, including chat. Ordinary sign-in still uses email and password. Administrator enrollment remains separate.

The server stores a keyed digest with a random nonce, expiry and attempt count. It signs each delivery request and sends it over HTTPS to the [owner's mail script](App/Neuro-Connect-Code/server/mail/Code.gs). Google handles the recipient address, code and delivery. The sender address is visible to recipients. Previously saved recovery codes stop working when this version is deployed.

### Connect the sender before releasing

1. Sign in with the Google account that should send resets. A dedicated mailbox keeps your personal address private. Open [a new Apps Script project](https://script.google.com/home/projects/create), replace the sample code with [Code.gs](App/Neuro-Connect-Code/server/mail/Code.gs) and save.
2. Run `initializeMail` once and approve the send-email permission. This creates a private `OTP_MAIL_KEY` under **Project Settings → Script Properties**. Keep the project private. Never paste that key into source code, chat or a browser client.
3. Choose **Deploy → New deployment → Web app**. Run as **Me**, with access for **Anyone** so Render can reach it without a Google login. Only the endpoint needs public access. The script checks the request signature, timestamp and nonce before sending one fixed reset message. If your organization prohibits public web apps, leave that restriction intact.
4. In the Render service environment, set `OTP_SCRIPT_URL` to the deployment URL ending in `/exec` and `OTP_MAIL_KEY` to the script property from step 2. For a local server, use its ignored `.env` file. Both settings are required. Restart after changes.
5. Verify receipt and sign-in with a test account you control. Monitor [Google's email quotas](https://developers.google.com/apps-script/guides/services/quotas). For key rotation, delete only the `OTP_MAIL_KEY` script property, run `initializeMail` again, then update the server. To disable sending, archive the web app deployment.

## Operational limits

The server fails to start without MONGODB_URI and a sufficiently long JWT_SECRET. Production origin checks apply to HTTP and Socket.IO. Rate limits, input limits, upload type checks, common binary signature checks and response security headers are enabled. Approved-doctor status and account activity are checked during sensitive operations, including events on an already connected socket.

There is no malware scanning, end-to-end encryption, automated retention policy or clinical compliance certification. Existing uploads are not migrated automatically. Use a fresh application database for the portfolio deployment and synthetic data only.

AI messages are sent from the server to Google Gemini; the UI discloses this. Gemini API keys remain server-side. The AI integration is educational support and is not a clinical service. Provider errors are returned without key material or upstream response bodies.

Report security concerns privately to the original author at dev.idrees@gmail.com.
