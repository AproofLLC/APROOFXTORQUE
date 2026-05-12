# AProof × Torque — public integration shell

**GitHub:** [`AproofLLC/APROOFXTORQUE`](https://github.com/AproofLLC/APROOFXTORQUE)  
**Description:** AProof × Torque — deterministic integrity proofs, live Torque retention events, and Solana devnet anchoring for proof-backed growth systems.

> This public repository contains the AProof x Torque integration shell only. The proprietary AProof deterministic proof engine is intentionally private and accessed through a hosted API boundary.

The stack runs **`PublicDemoProofEngineAdapter`** (fixture mode, clearly labeled) when `APROOF_ENGINE_API_URL` / `APROOF_ENGINE_API_KEY` are unset. Point those variables at your **private** hosted engine to exercise the real API contract without shipping engine source here.

See also [`docs/public-architecture.md`](docs/public-architecture.md).

## Project overview

| Area | Role |
|------|------|
| `backend/` | Fastify API: sandbox session, subject reads via adapters, live Torque ingest, reward gating, leaderboard |
| `frontend/` | Vite + React dashboard (explorer links, proof status, retention story) |
| `docs/` | Architecture notes |

This repository demonstrates the **integration layer** between a hosted AProof engine, Torque custom events, and Solana **devnet** metadata surfaced in the UI. No canonical proof engine, baselines, or pipeline implementation lives in this tree.

## Torque integration

- **Live mode** posts to Torque’s HTTP ingest (default `https://ingest.torque.so/events`) using the configured API key header shape for that host.
- **Verified live**: successful HTTP is not enough; the adapter checks host alignment and response metadata so “live” in logs means the outbound call genuinely reached the intended Torque surface.
- **Custom events** carry proof status, anchor metadata, scenario tags, and reward eligibility fields expected by the demo dashboards and tests.

Configure Torque via `backend/.env` (copy from `.env.example` or `backend/.env.example`). Never commit real keys.

## Solana devnet anchoring

- Anchoring is represented in **`SubjectOverview`** / event payloads: `anchor_tx_signature`, `anchor_explorer_url`, and `solana_cluster` (e.g. `devnet`).
- The UI builds explorer links from that metadata so reviewers can open transactions on Solana devnet. This repo does **not** ship wallet keys or on-chain signing logic—only display and ingest of anchor fields the engine (or fixtures) supplies.

## Reward gating

- **`eligible_for_rewards`** and scenario outcome drive whether Torque events include non-zero `points_awarded`.
- **Failures** still emit visibility events (`aproof.failure_detected`) but **do not** increase leaderboard totals when gating says no reward.
- **Live HTTP failures** (non-2xx / unverified host): events may be recorded with `points_awarded = 0` and `verified_live` false—points are not awarded on a failed ingest.

## Trilogy scenario walkthrough

Expected progression (see `backend/src/integrations/torque/torque-adapter.test.ts`):

1. **Clean proof** — live Torque sync succeeds, Solana devnet anchor fields present, reward-eligible path, **+70** total (clean + anchor + angles in the scripted scenario).
2. **Failure proof** — failure is visible in events, **`points_awarded = 0`**, leaderboard totals **unchanged** from the failure leg.
3. **Runtime upgrade + campaign completion** — runtime verified, campaign integrity bonus applied once, **final leaderboard total = 250**.

Automated verification:

```bash
cd backend && npm install && npx vitest run src/integrations/torque/torque-adapter.test.ts
```

Full end-to-end runs (live Torque + real engine URL) require valid credentials in `backend/.env` and are not executed in CI by default.

## Public vs private architecture boundary

```text
 Browser → Fastify (this repo)
             ├─ RemoteProofEngineAdapter     → HTTPS private AProof Engine API
             ├─ PublicDemoProofEngineAdapter → synthetic SubjectOverview (fixtures)
             └─ TorqueAdapter                → POST https://ingest.torque.so/events
```

Deterministic evaluation, internal baselines, and proprietary pipeline code stay in the **private** engine. This repo ships HTTP clients, DTO shaping, Torque ingest, and the demo UI only.

Private engine routes consumed by the remote adapter include (indicatively):

- `POST /v1/integration/scenarios/run`
- `GET /v1/integration/subjects/:id/overview`
- `GET /v1/integration/subjects/:id/proofs`, `/events`, `/failures`, `/traceability`, `/baselines`
- `GET /v1/integration/proofs/:id`

## Setup

```bash
cd backend && npm install
cd ../frontend && npm install
```

Copy `.env.example` to **`backend/.env`** and set placeholders locally. Optional: symlink or duplicate values from repo-root `.env.example` (same content).

```bash
# Terminal 1
cd backend && npm run dev

# Terminal 2
cd frontend && npm run dev
```

- API default: `http://127.0.0.1:3020` (override with `PORT` / `APROOF_PORT` where supported)
- UI: port from `frontend/vite.config.ts` (commonly `5283`)

## Demo flow (operator)

1. Start backend + frontend with fixture mode or pointed at your hosted engine.
2. Walk the trilogy from the UI or scripted scenarios; confirm Torque events in your project and devnet links in the dashboard.
3. Induce a failure path and confirm **zero** leaderboard delta from that leg.
4. Complete runtime + campaign leg and confirm **250** on the leaderboard.

## Builder friction log

- **Two `.env.example` paths** — root and `backend/` document the same variables; the runtime file is **`backend/.env`**.
- **Fixture vs live engine** — without engine URL + key, behavior is intentionally synthetic; do not confuse with production proofs.
- **Torque credentials** — ingest URL, path, and API key must match your Torque project; misconfigured hosts are rejected as non-live.
- **Solana** — this demo surfaces devnet metadata only; funded wallets and Mainnet are out of scope here.

## Security

- No proprietary engine source, `protocol/`, `pipeline/`, `baselines/`, `angles/`, or `product/` trees.
- No committed secrets: only placeholder values in `.env.example`; real keys belong in untracked `backend/.env` / `frontend/.env` (see `.gitignore`).
