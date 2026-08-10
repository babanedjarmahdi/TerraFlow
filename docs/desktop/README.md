# TerraFlow — Desktop Runtime Track

> This directory documents the **Desktop Runtime** development track. It is authored by the
> Core/Web track as the handoff to the future Desktop agent. The Desktop track does not
> exist yet — everything here is **PLANNED / PROPOSED / NOT IMPLEMENTED**.

## What the Desktop Runtime is

A thin, platform-specific layer that makes the existing TerraFlow Core locally runnable and
continuously operational. Its primary purpose is to host the Core runtime so capabilities
that must run independently of the browser (notably **Watchers**) keep running.

- It is NOT a second TerraFlow product.
- It is NOT allowed to create a separate Desktop-owned UI.
- It is NOT allowed to duplicate the Engine or fork domain logic.
- It hosts the existing Core Web/PWA UI locally (the Web/PWA UI remains the primary product
  interface).

## The two tracks

```
            TERRAFLOW PRODUCT
                   │
      ┌────────────┴────────────┐
      │                         │
  CORE / WEB              DESKTOP RUNTIME
      │                         │
  Product logic             Runtime layer
  Engine                     Launcher
  API                        Installer
  PWA                        Process lifecycle
  Domain                     Watcher hosting
  Features                   Local services
      │                         │
      └────────── CONTRACT ─────┘
```

The product vision and platform-independent architecture are shared
(`docs/product/README.md`, `docs/architecture/README.md`). The implementation roadmaps are
separate: this document + the Desktop repository for Desktop; `docs/ROADMAP.md` for Core/Web.

## Repository separation

The Desktop Runtime lives in a **separate repository**: **`TerraFlow-Desktop`**
(`https://github.com/babanedjarmahdi/TerraFlow-Desktop`), created from this track. It
contains ONLY the platform/runtime/distribution layer and depends on Core through contracts
and build artifacts — never duplicated source.

The Core repository (this one) remains the source of truth for the Engine, API, Web/PWA,
domain model, database contracts, artifact contracts, execution model, watcher contracts,
and platform-independent product architecture.

## Status

**GREENFIELD.** No launcher, installer, packaging, process supervisor, Docker orchestration,
or auto-start has been implemented. The only desktop artifact that ever existed
(`scripts/desktop/install.mjs` in Core) was an **untested prototype**; it has been ported to
the Desktop repository as `reference/install-draft.mjs` and is explicitly reference-only.

## Documents

| Document | Purpose |
|---|---|
| `MASTER_HANDOFF.md` | The self-contained handoff for the future Desktop agent (start here). |
| `docs/product/README.md` (Core) | Shared product truth the Desktop must respect. |
| `docs/architecture/README.md` (Core) | Current Core architecture + platform boundary table. |
| `TerraFlow-Desktop` repo `docs/PLAN.md` | Desktop-specific implementation plan (phases 0–8). |
| `TerraFlow-Desktop` repo `docs/CONTRACT_WITH_CORE.md` | Exact contracts Desktop must respect. |
| `TerraFlow-Desktop` repo `docs/TESTING.md` | Planned test matrix for the Desktop track. |

## Rules for the Desktop agent

1. Desktop adapts to Core; never distort Core to fit Desktop.
2. Do not modify Core behavior, engine, domain logic, or the Web UI source.
3. If a genuine Core change is required, propose it as a documented contract/change request.
4. Keep the Core repository clean; keep desktop implementation out of the Core repo.
