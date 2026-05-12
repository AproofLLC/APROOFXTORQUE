import { createHash } from "node:crypto";

/** Same algorithm as private monolith `deterministicUuidFromSeed` for sandbox subject id parity. */
export function deterministicUuidFromSeed(seed: string): string {
  const hex = createHash("sha256").update(seed, "utf8").digest("hex");
  const raw = hex.slice(0, 32).split("");
  raw[12] = "5";
  raw[16] = ((parseInt(raw[16] ?? "0", 16) & 0x3) | 0x8).toString(16);
  return `${raw.slice(0, 8).join("")}-${raw.slice(8, 12).join("")}-${raw.slice(12, 16).join("")}-${raw.slice(16, 20).join("")}-${raw.slice(20, 32).join("")}`;
}
