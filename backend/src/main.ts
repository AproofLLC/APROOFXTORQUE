import { buildServer } from "./server.js";

const port = Number(process.env.PORT ?? process.env.APROOF_PORT ?? "3020");
const host = process.env.HOST ?? "0.0.0.0";

const d = await buildServer();
await d.listen({ port, host });
console.info(`aproof-torque-public-demo API on http://${host}:${port}`);

const mode = (process.env.APROOF_ENGINE_API_URL ?? "").trim() ? "remote" : "public_fixture";
if (mode === "public_fixture") {
  console.warn(
    "[aproof-public] No APROOF_ENGINE_API_URL — running PublicDemoProofEngineAdapter (fixtures only).",
  );
}
