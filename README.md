# Neuro Connect

**Live application:** [neuro-connect-devidrees.onrender.com](https://neuro-connect-devidrees.onrender.com)

Neuro Connect is a student counseling application with student, doctor and administrator workflows. It combines appointment requests, private session chat, community posts and a Gemini-powered wellness companion.

## Features

- Students browse approved doctors, request appointments and choose an anonymous session alias.
- Doctors review requests, chat with assigned students and publish posts with images.
- Administrators review private qualification documents, approve doctors and view recorded platform statistics.
- Session participants exchange real-time messages and authenticated attachments.
- The AI companion retains recent conversation context and offers educational support through a server-side Gemini proxy. It does not replace professional care.

## Technology and architecture

React 18, Vite, Tailwind CSS, React Router and Axios form the client. Node.js, Express, Mongoose, JWT, bcrypt, Multer and Socket.IO form the backend. MongoDB stores accounts, sessions, posts, messages and upload bytes.

A single Node process serves the built React application, REST API and Socket.IO endpoint. API middleware authenticates JWTs and checks roles; routes enforce session membership and doctor approval. Anonymous student identity is redacted from doctor-facing session, message and typing payloads. Attachments are served through authenticated API requests rather than a public upload directory.

```text
Neuro-Connect/
  App/Neuro-Connect-Code/
    client/                 React application and Vite configuration
    server/                 Express routes, models, Socket.IO and tests
    test/browser.mjs        Production browser workflow checks
    package.json            Client dependencies and scripts
  docs/                     Security and delivery notes
  Images/                   Original application screenshots
  render.yaml               Single-service free Render configuration
```

## Run a local demo

From the repository root, run:

```powershell
npm run install:app
npm run local
```

Open [http://localhost:8000](http://localhost:8000). The local command builds the client, generates an ignored server/.env when needed, starts a dedicated MongoDB on loopback port 27018, and creates synthetic student, doctor and administrator accounts. Their generated passwords are stored only in the ignored .local-data/demo-accounts.json file. Sessions, messages and uploads persist in .local-data/mongodb across restarts. Keep the terminal running; Ctrl+C stops processes started by the command.

This command refuses production settings and external database URLs, and checks database ownership before creating demo accounts. It binds the web app and database to this computer only. An existing application on port 8000 must be stopped before starting another instance. The first run may download a free MongoDB binary if one is not already cached.

For live AI replies, add fresh GEMINI_API_KEY and GEMINI_MODEL values to App/Neuro-Connect-Code/server/.env and restart. No AI credentials are generated or reused.

## Manual local setup

Use Node.js 22.22 or later in the Node 22 line, npm, and a local MongoDB instance or a fresh MongoDB Atlas Free cluster. From PowerShell:

```powershell
git clone https://github.com/devidrees/Neuro-Connect.git "$env:USERPROFILE\Desktop\Neuro-Connect"
Set-Location "$env:USERPROFILE\Desktop\Neuro-Connect"
git switch deployment-production
npm run install:app
Copy-Item App/Neuro-Connect-Code/server/.env.example App/Neuro-Connect-Code/server/.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Set MONGODB_URI and paste the generated value into JWT_SECRET in the ignored server/.env file. Supply a fresh Gemini key and an available free model if AI replies are needed. Then run the backend and frontend in separate terminals:

```powershell
npm run server --prefix App/Neuro-Connect-Code
npm run dev --prefix App/Neuro-Connect-Code
```

Open http://localhost:5173. Vite proxies API and Socket.IO requests to port 8000. For a production-style local run, use npm run build followed by npm start at the repository root, then open http://localhost:8000.

To create the first administrator, set ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 12 characters in server/.env, then run npm run seed --prefix App/Neuro-Connect-Code/server. This only creates a new administrator and refuses to overwrite an account. Remove ADMIN_PASSWORD afterward. Register doctors through the UI and approve them through the administrator panel; public registration cannot create an administrator.

## Environment variables

| Variable | Location | Purpose |
| --- | --- | --- |
| MONGODB_URI | Server only | Required database connection; use a fresh database credential. |
| JWT_SECRET | Server only | Required random signing secret, at least 32 characters. |
| PORT | Server | HTTP and Socket.IO port; defaults to 8000 locally. Render supplies it. |
| HOST | Server | Bind address; local demo enforces 127.0.0.1. Deployment defaults to 0.0.0.0. |
| NODE_ENV | Server | Set to production on Render. |
| CLIENT_URL | Server | Optional comma-separated exact allowed origins. Render's own URL is allowed automatically. |
| GEMINI_API_KEY, GEMINI_MODEL | Server only | Fresh key and currently available model. Missing configuration returns HTTP 503 without exposing secrets. |
| ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD | Server only | One-time administrator bootstrap; remove the password after use. |
| VITE_API_BASE_URL, VITE_SOCKET_URL | Client build | Optional backend origins for a split deployment. Leave blank for the recommended single service. |
| DEV_API_TARGET | Vite development server | Optional local proxy target; defaults to http://127.0.0.1:8000. |

Never place a secret in a VITE_ variable: client build variables are public. See the server and client .env.example files for templates.

## Free deployment

The verified application uses one Free Render Node service and an Atlas Free cluster in Singapore. Render generates JWT_SECRET. Blueprint auto-sync and service auto-deploy are disabled; future releases require a manual deploy or Blueprint plan and approval. The current AI endpoint returns HTTP 503 until a fresh Gemini key and model are configured.

Use the root [render.yaml](render.yaml) to create one **Free** Render web service from the deployment-production branch. The build installs locked dependencies and builds the client; the server hosts client routes, API requests and WebSockets on the same origin. Netlify is unnecessary for this architecture.

1. Create or select an Atlas **Free** cluster and a new database user restricted to the application database. Allow the Render service's documented outbound IP ranges in Atlas Network Access.
2. In Render, create a Blueprint from this repository and branch. Verify plan: free; do not add disks, paid databases, trials or billing upgrades.
3. Supply MONGODB_URI, GEMINI_API_KEY and GEMINI_MODEL as server environment values. Render generates JWT_SECRET. Use Gemini credentials from a project with billing disabled and confirm the chosen model has a free quota.
4. Deploy and confirm /api/health reports database: connected. Create the administrator by running the bootstrap locally against the new database using the same ignored server environment; do not publish a bootstrap endpoint.
5. Verify registration, doctor approval, booking, two-user chat and private downloads on the public URL before sharing the deployment.

Render Free services sleep when idle and lose local filesystem changes. Uploads therefore live in MongoDB, with a 10 MiB per-file limit. Database capacity and free service quotas still constrain usage. See [Render Free limits](https://render.com/docs/free), [Blueprint reference](https://render.com/docs/blueprint-spec) and [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). This setup is intended for a portfolio demonstration using synthetic data.

## Verification and security

Run npm run build, npm run lint and npm test from the repository root. Backend tests create an isolated disposable MongoDB database and exercise authentication, role checks, appointments, anonymity, private uploads, WebSocket and polling transports. AI provider responses are mocked; live Gemini access requires a fresh key.

For browser checks, run npm run test:browser --prefix App/Neuro-Connect-Code after building. Tests use installed Chrome on Windows; on Linux install the Playwright Chromium browser first. The test database contains synthetic accounts and files only. The first test run may download a MongoDB test binary; MONGOMS_SYSTEM_BINARY can point to an existing compatible executable.

Read [SECURITY.md](SECURITY.md) for required credential rotation and historical exposure, and [docs/DELIVERY.md](docs/DELIVERY.md) for verified results and deployment blockers. Existing deployment credentials and old uploaded files have not been used for testing.

## Screenshots

<p align="center">
  <img src="Images/Home%20page.png" alt="Home page" width="49%" />
  <img src="Images/Sign%20up%20pages.png" alt="Sign up pages" width="49%" />
</p>
<p align="center">
  <img src="Images/Students%20can%20find%20registered%20docs.png" alt="Students can find registered doctors" width="49%" />
  <img src="Images/Students%20can%20view%20profiles.png" alt="Students can view profiles" width="49%" />
</p>
<p align="center">
  <img src="Images/AI%20Counselor%20Bot.png" alt="AI Counselor Bot" width="49%" />
  <img src="Images/Admin%20Panel%20Overview.png" alt="Admin Panel Overview" width="49%" />
</p>
<p align="center">
  <img src="Images/Admin%20Panel%20Overview%202.png" alt="Admin Panel Overview 2" width="49%" />
  <img src="Images/Admin%20Panel%20Users.png" alt="Admin Panel Users" width="49%" />
</p>
<p align="center">
  <img src="Images/Admin%20doctor%20aprrove.png" alt="Admin doctor aprrove" width="49%" />
  <img src="Images/doc%20ver%201.png" alt="Doctor verification 1" width="49%" />
</p>

## Authorship and license

© 2025 Mohammad Idrees Bhat

All rights reserved. Use, distribution, or modification without permission is prohibited.

Contact: dev.idrees@gmail.com
