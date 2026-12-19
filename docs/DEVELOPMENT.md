# Development and verification

Use Node.js 22 and run commands from the repository root.

```sh
npm run install:app
npm run local
```

The [local demo](http://localhost:8000) uses a dedicated MongoDB instance on loopback.
Keep the ignored `.local-data/` directory private. It holds the local database, demo credentials and logs.
Stop the launcher before reinstalling dependencies.

## Checks

Build before the browser suite so the tests exercise the current production bundle.
On Windows the browser suite uses Chrome. On Linux and macOS install Chromium with
`npx playwright install chromium` from `App/Neuro-Connect-Code`.

```sh
npm run build
npm run lint
npm test
npm run test:browser
```

The tests use synthetic accounts and temporary databases. They do not need Atlas or a Gemini key.
GitHub Actions also audits both application lockfiles on pushes and pull requests to `main`.

## Production

The [Render Blueprint](../render.yaml) defines one free service for the React bundle, API and Socket.IO.
The production branch is `main`. Check the [workflow results](https://github.com/devidrees/Neuro-Connect/actions/workflows/verify.yml),
match the live Render commit to the tested revision and verify [database readiness](https://neuro-connect-devidrees.onrender.com/api/health).
See [security notes](../SECURITY.md) for credential rotation, administrator activation and recovery.
