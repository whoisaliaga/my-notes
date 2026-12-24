# Desktop application (Tauri 2) — Linux

The same Next.js frontend is bundled as a native desktop app with a Tauri 2 shell:

- `src-tauri/` — Rust shell (window + Tauri protocol only; no filesystem/shell/network plugins).
- `pnpm build:desktop` — static export of the frontend into `out/` (`NEXT_OUTPUT=export`).
- `tauri.conf.json` — window size, CSP, bundle target (`deb`), icons.
- Minimal capability: `core:default` for the `main` window only.
- Storage: the webview's IndexedDB lives in the app's data directory (persistent across restarts).
- IndexedDB origin is the Tauri app protocol, so data written by the web version (http://localhost:3000)
  is **not** shared with the desktop app — use Backup → Download backup / restore to move data.

## Prerequisites (Ubuntu 26.10, once)

Tauri 2 on Linux needs Rust and WebKitGTK development headers:

```bash
sudo apt update
sudo apt install -y librsvg2-dev libxdo-dev libayatana-appindicator3-dev \
  build-essential curl wget file libssl-dev libwebkit2gtk-4.1-dev libgtk-3-dev
```

Rust (already present: `rustc 1.100.1`). Verify:

```bash
pkg-config --modversion webkit2gtk-4.1 librsvg-2.0 xdo ayatana-appindicator3-0.1
```

## Development

```bash
pnpm install
pnpm desktop:dev     # starts `pnpm dev` and opens the Tauri window against http://localhost:3000
```

## Release build

```bash
pnpm desktop:build   # static export + cargo release + bundles
```

Artifacts (under `src-tauri/target/release/`):

- `my-notes` — standalone binary (needs runtime libs already present on Ubuntu desktop)
- `bundle/deb/my-notes_0.1.0_amd64.deb` — install with `sudo apt install ./...deb`

AppImage is intentionally not in `bundle.targets`: on Ubuntu 26.10 Tauri's bundled
`linuxdeploy-plugin-gtk` fails (GLib schema copy conflict) and AppImages need FUSE 2, which
Ubuntu ships as FUSE 3 only. Re-add `"appimage"` to `bundle.targets` on a distro where it works.

After installing the `.deb`, `my-notes` appears in the application menu (category Productivity)
with its icon. You can also run the standalone binary `src-tauri/target/release/my-notes` directly.

If the window does not appear on a Wayland session (WebKitGTK DMABUF / compositor quirk), launch
with `GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 my-notes`.

## Data location & backup

- App data directory: WebKitGTK data store under `~/.local/share/` for the app identifier
  `dev.mynotes.pkms` (IndexedDB with notebooks, pages, assets).
- Everything works offline; the app makes no network requests in the MVP.
- Use **Backup & restore** (top bar) to export a JSON backup or move your library between the
  browser build and the desktop build.
- GitHub tokens (Phase 3) must live in the OS keychain, never in IndexedDB or the repo; the
  Tauri build will use a keychain plugin, the web build the sync gateway session.

## Notes / limitations

- `pnpm build:desktop` sets `output: "export"`; the web build (`pnpm build`) keeps the server
  output and CSP headers from `next.config.ts`.
- Desktop CSP is declared in `tauri.conf.json` (no third-party scripts; images from `blob:`/`data:`).
- Mermaid/KaTeX render offline from bundled assets.
- Clipboard image paste relies on the WebKitGTK clipboard; if the desktop webview does not expose
  image clipboard data, use the toolbar image picker or drag & drop (both use the same upload path).
