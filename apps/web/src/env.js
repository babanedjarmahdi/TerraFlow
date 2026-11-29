// Build-target feature flags (injected by Vite from VITE_* env vars).
// WATCHER_ENABLED: watch workflows need continuous background execution and
// direct access to local folders — capabilities a public website can't have.
// Local/dev builds set VITE_WATCHER_ENABLED=true (apps/web/.env); the public
// web build leaves it unset (or sets it false), so watcher UI/runtime is
// hidden and the /watchers route shows the explainer landing page instead.
export const WATCHER_ENABLED = import.meta.env.VITE_WATCHER_ENABLED === 'true';

// Where visitors download TerraFlow Desktop (one-click Windows installer .exe
// with a bundled node, so nothing else needs installing, built by
// TerraFlow-Desktop `npm run build:release`).
// Served same-origin from apps/web/public/downloads/ (copied into dist at build).
// Override at build time with VITE_DESKTOP_DOWNLOAD_URL for an external asset
// (e.g. a GitHub Releases URL).
export const DESKTOP_DOWNLOAD_URL =
  (import.meta.env.VITE_DESKTOP_DOWNLOAD_URL || '').trim().replace(/\/$/, '') ||
  '/downloads/TerraFlow-Setup.exe';
