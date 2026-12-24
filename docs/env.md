# Environment configuration (example, no secrets)

The MVP requires **no environment variables**: everything runs locally (IndexedDB, no network).

When Phase 3 lands, create a local file named `.env.local` (never committed — covered by
`.gitignore`) with the variables below. Only a public OAuth client id is ever needed for the
GitHub Device Flow; the client secret must never appear in the repo or client.

```
GITHUB_CLIENT_ID=<your public GitHub OAuth app client id>
NEXT_PUBLIC_SYNC_GATEWAY_URL=http://localhost:8000/api/v1
```

Rules:

- Never commit `.env.local`, tokens, or any credential.
- Tokens are not stored in IndexedDB, localStorage, backups, exports or the repository.
- The web build proxies GitHub calls through the sync gateway (HttpOnly session); the Tauri build
  uses the OS keychain.
