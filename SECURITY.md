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

New passwords require at least eight characters, including a number and a symbol. The maximum is 72 UTF-8 bytes. Existing passwords continue to work until changed.

The server reserves the normalized ADMIN_EMAIL address. Public registration cannot create an administrator or claim that address. A partial unique index limits the database to one administrator. Login and every authenticated request check the current role and configured address.

For first sign-in, generate 32 cryptographically random bytes as lowercase hex. Set ADMIN_SETUP_HASH to the SHA-256 hex digest of the normalized address, a colon and that code. Set ADMIN_SETUP_EXPIRES_AT to a short UTC deadline. To transfer an existing demo admin, set ADMIN_MIGRATE_FROM to its exact email. The server replaces its password and disables the account until activation. It refuses to promote a public account. Provide the owner a private /admin/setup link with the code in the URL fragment over a trusted channel. Anyone with the unused link and address can activate the account. This flow relies on private delivery of the link for identity verification.

The setup form removes the fragment from browser history and accepts one new password. Activation consumes the invitation atomically. Reissuing an expired invitation for a pending account requires a new digest and deadline. After activation, the owner signs in at /login. Keep ADMIN_EMAIL configured. Setup variables can be removed after activation.

The server issues signed JWTs in HttpOnly, SameSite=Strict cookies with Secure and the __Host- prefix in production. Administrator sessions last 30 minutes and other sessions last two hours. API and Socket.IO access checks require valid issuer, audience, subject, expiration, role and an active login record. Logout removes that record and disconnects the session's sockets. Key rotation invalidates all sessions.

## Password recovery

Open **Dashboard → Recovery passkey** while signed in, enter your current password and choose **Create passkey**. Use a trusted device or password manager with a screen lock. Each account supports one recovery passkey. Replacing or removing it revokes the previous credential. Also delete stale copies in the device’s passkey settings.

Choose **Forgot password? → Use a passkey** on the same site and verify with the device. Confirm the selected account, then set a new password within five minutes. The reset signs out all sessions, including chat. Ordinary sign-in and first-time administrator activation stay separate. No email is sent. Without an enrolled, accessible passkey there is no self-service reset. Previously saved recovery codes no longer work.

WebAuthn requires HTTPS or localhost. The server checks the exact frontend origin against the Render URL or configured client origins and verifies the relying party hostname. The local and hosted sites need separate enrollment. Challenges expire after two minutes and are consumed once. A verified assertion issues a short-lived, HttpOnly reset cookie. Only its digest is stored. The server stores the passkey public key and credential metadata. The private key and device unlock information remain with the authenticator or its passkey provider.

## Administrator workspace

The sole administrator can review doctor applications and their verification documents, search accounts, flag follow-ups, and moderate community posts and comments. Follow-ups are visible only in administration and have no effect on account access. Hiding a post or comment removes it from the community feed. It does not delete the original or change access to previously shared image URLs.

Session reports and CSV exports contain daily totals. They exclude participant identities, booking text, counseling notes, messages and private attachments. The activity log records administrative actions from this release onward, with actor and target references, predefined reasons, timestamps and outcomes. An interrupted action can remain pending. Check the current record before retrying.

## Operational limits

The server fails to start without MONGODB_URI and a sufficiently long JWT_SECRET. Production origin checks apply to HTTP and Socket.IO. Rate limits, input limits, upload type checks, common binary signature checks and response security headers are enabled. Approved-doctor status and account activity are checked during sensitive operations, including events on an already connected socket.

There is no malware scanning, end-to-end encryption, automated retention policy or clinical compliance certification. Existing uploads are not migrated automatically. Use a fresh application database for the portfolio deployment and synthetic data only.

AI messages are sent from the server to Google Gemini; the UI discloses this. Gemini API keys remain server-side. The AI integration is educational support and is not a clinical service. Provider errors are returned without key material or upstream response bodies.

Report security concerns privately to the original author at dev.idrees@gmail.com.
