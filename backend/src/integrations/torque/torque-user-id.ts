export function normalizeTorqueUserId(raw: string | undefined | null): string {
  const s = (raw ?? "").trim();
  return s.length > 0 ? s : "demo-user";
}
