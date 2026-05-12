import { randomUUID } from "node:crypto";

export type DemoMemSession = {
  token: string;
  userId: string;
  organizationId: string;
  environmentId: string;
  environmentName: string;
  expiresAtMs: number;
  subjectIdsByRail: Record<string, string>;
  primarySubjectId: string;
};

const sessions = new Map<string, DemoMemSession>();

export function createDemoSession(params: {
  userId: string;
  organizationId: string;
  environmentId: string;
  environmentName: string;
  subjectIdsByRail: Record<string, string>;
  primarySubjectId: string;
}): DemoMemSession {
  const token = randomUUID();
  const row: DemoMemSession = {
    token,
    userId: params.userId,
    organizationId: params.organizationId,
    environmentId: params.environmentId,
    environmentName: params.environmentName,
    expiresAtMs: Date.now() + 7 * 24 * 60 * 60 * 1000,
    subjectIdsByRail: params.subjectIdsByRail,
    primarySubjectId: params.primarySubjectId,
  };
  sessions.set(token, row);
  return row;
}

export function getDemoSession(token: string | null | undefined): DemoMemSession | null {
  if (!token) return null;
  const s = sessions.get(token);
  if (!s || s.expiresAtMs < Date.now()) {
    if (s) sessions.delete(token);
    return null;
  }
  return s;
}

export function extractSessionToken(cookieHeader: string | undefined): string | null {
  const m = cookieHeader?.match(/(?:^|;\s*)aproof_session=([^;]+)/);
  if (!m?.[1]) return null;
  try {
    return decodeURIComponent(m[1].trim());
  } catch {
    return m[1].trim();
  }
}

export function buildSessionSetCookieHeader(token: string): string {
  const maxAge = 7 * 24 * 60 * 60;
  return `aproof_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
}
