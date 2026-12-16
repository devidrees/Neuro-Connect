# Security notes

## Required credential rotation

The original public repository contained a MongoDB Atlas URI in server/server.js, a Gemini API key in client/src/pages/AIChat.jsx, and a shared literal JWT signing secret in the authentication and Socket.IO code. The previous seed script and documentation also advertised fixed account passwords.

Treat all of these as compromised. Revoke the old Gemini key, replace the Atlas database user's password or create a new restricted database user, and generate a new random JWT_SECRET. Reset or disable any accounts created with the old seed passwords and invalidate old sessions. Review provider access logs for misuse. No exposed credential was used to connect to a database or an AI provider during this work.

Removing values from the new branch does not remove them from Git history, the existing main branch, forks or caches. Rotate credentials even if history is later cleaned. No history rewrite or force push was performed.

## Private files and identity

The old public upload mount exposed chat attachments and doctor verification documents. Runtime upload artifacts are now excluded from Git and deployment; their local copies are retained. Six previously tracked upload artifacts were removed from the branch index. The original README screenshots and all Images assets are preserved.

Existing public history can still contain those upload artifacts and screenshots. The owner should review their contents for personal data and decide whether repository-history cleanup and provider cache removal are required. This work does not claim that historical exposure has been erased.

New files are stored in the MongoDB uploads collection, never in a public static directory. Requests to /api/files/:id require a valid JWT and an authorization check. Chat files require session membership; verification documents require their owner or an administrator; post images are available to authenticated users. JWTs are never included in download URLs. The browser retrieves protected bytes using Authorization headers and displays temporary blob URLs.

Anonymous sessions redact student identity from doctor-facing API and Socket.IO payloads. Students can still identify themselves through message text or file names, and application operators with database access retain the underlying account references. This is an alias feature, not anonymity from the database operator.

## Operational limits

The server fails to start without MONGODB_URI and a sufficiently long JWT_SECRET. Production origin checks apply to HTTP and Socket.IO. Rate limits, input limits, upload type checks, common binary signature checks and response security headers are enabled. Approved-doctor status and account activity are checked during sensitive operations, including events on an already connected socket.

JWTs retain the application's localStorage storage model and expire after 24 hours; password changes do not provide per-token revocation. Key rotation invalidates all sessions. There is no malware scanning, end-to-end encryption, automated retention policy or clinical compliance certification. Existing uploads are not migrated automatically. Use a fresh application database for the portfolio deployment and synthetic data only.

AI messages are sent from the server to Google Gemini; the UI discloses this. Gemini API keys remain server-side. The AI integration is educational support and is not a clinical service. Provider errors are returned without key material or upstream response bodies.

Report security concerns privately to the original author at dev.idrees@gmail.com.
