# Environment configuration (example, no secrets)

The MVP requires **no environment variables**: everything runs locally (IndexedDB, no network).

When Phase 3 lands, create a local file named `.env.local` (never committed — covered by
`.gitignore`) with the variables below. Only a public OAuth client id is ever needed for the
GitHub Device Flow; the client secret must never appear in the repo or client.

```
# Public OAuth App client id used by the GitHub Device Flow (no client secret needed).
# It is read by src/sync/auth.ts via process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID at build time.
NEXT_PUBLIC_GITHUB_CLIENT_ID=<your public GitHub OAuth app client id>
NEXT_PUBLIC_SYNC_GATEWAY_URL=http://localhost:8000/api/v1
```

To create the OAuth App: GitHub → Settings → Developer settings → OAuth Apps → New OAuth App;
enable **Device Flow**; the client id is public, the client secret is never used or stored.

Token storage: the desktop build (Tauri) keeps the token in the OS keyring (Secret Service via
`keychain_get/set/delete` Tauri commands, service `dev.mynotes.pkms`, key `github_token`); the
web build keeps it in memory only and never writes it to IndexedDB/localStorage.

Rules:

- Never commit `.env.local`, tokens, or any credential.
- Tokens are not stored in IndexedDB, localStorage, backups, exports or the repository.
- The web build proxies GitHub calls through the sync gateway (HttpOnly session); the Tauri build
  uses the OS keychain.
