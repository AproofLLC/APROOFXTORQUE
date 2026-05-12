# Public architecture

## This repository

- **backend/** — HTTP integration shell, session + sandbox UX, Torque, Solana metadata via `SubjectOverview` JSON from the engine or fixtures.
- **frontend/** — Dashboard.
- **Proof engine access** — only via `RemoteProofEngineAdapter` (private API) or `PublicDemoProofEngineAdapter` (labeled fixtures).

## Data flow (text)

```text
 Browser  →  Fastify (public repo)
               ├─ RemoteProofEngineAdapter  →  HTTPS private AProof Engine API
               └─ PublicDemoProofEngineAdapter  →  synthetic overview (fixture mode)
               └─ TorqueAdapter  →  POST https://ingest.torque.so/events
```

## Why no engine source here

Deterministic evaluation, canonicalization, baselines, and failure intelligence remain **proprietary** and ship only in your private deployment.
