import type { DemoSandboxAction } from "../dto/sandbox-actions.js";

const lastBySubject = new Map<string, DemoSandboxAction>();

export function recordFixtureDemoAction(subjectId: string, action: DemoSandboxAction): void {
  lastBySubject.set(subjectId, action);
}

export function clearFixtureDemoActions(): void {
  lastBySubject.clear();
}

export function getFixtureDemoAction(subjectId: string): DemoSandboxAction | undefined {
  return lastBySubject.get(subjectId);
}
