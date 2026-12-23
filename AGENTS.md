# AGENTS.md

Read [NORTE.md](NORTE.md), this project's map, before planning, reviewing or ruling on work here.

## What it is

Proyección renders A2UI 1.0 in browser and Three.js hosts.
Its catalogs and transport bindings support typed actions from the same application.
Applications retain their own state and authority.

## What is live

The maintained standalone release is `v0.1.0-alpha.24`. Verify its source
with `git ls-remote --tags origin refs/tags/v0.1.0-alpha.24`.
Each receiving host chooses its own exact renderer pin. Its deployment
record is the source of truth for its installed renderer.

## How to work

- Install with Node 22 and `npm ci`.
- Run `npm test` and `npm run build`. Set `PROYECCION_CHROMIUM` to your
  Chromium executable when it is outside the default locations.
- Run `npm run check:package` to exercise the installed archive.
- Run `npm run dev:shared` for the loopback workbench.
- Review short branches against `main`. Release through a selected tag
  on `main` and verify what the receiving host uses.

## Where everything is

| Path | Purpose |
| --- | --- |
| `src/` | Renderer, spatial catalog and bindings |
| `test/` | Browser, protocol and application contract checks |
| `test-support/` | Test harnesses and reusable DAC probes |
| `examples/` | Runnable workbench |
| `docs/conformance.md` | Pinned A2UI specification and evidence |
| `docs/holodeck-hud.md` | Host integration |
| `docs/daimon-app-contract-v0.md` | DAC v0 application contract |
| `STATE.md` | Short project status |

## What not to touch

Preserve existing renderer entry points and receiver authority. Keep private
operational records outside published source. Nicolás's 2026-11-28 refactor
keeps lineage, identity and scope unchanged and reserves history rewrites,
branch deletion, visibility changes and live contract changes for his decision.

## What comes next

See [STATE.md](STATE.md) and the
[DAC v0 milestone](docs/daimon-app-contract-v0.md#current-evidence-and-next-receiver).
