/**
 * Public demo: per-rail default angle list for UI only.
 */
import {
  type AutoEnabledAngleRail,
  AUTO_ENABLED_ANGLES_BY_RAIL,
} from "./auto-enabled-angles-public";

export { AUTO_ENABLED_ANGLES_BY_RAIL, type AutoEnabledAngleRail };

export function isAngleActiveByDefaultForRail(rail: string, angle: string): boolean {
  if (!(rail in AUTO_ENABLED_ANGLES_BY_RAIL)) return false;
  return (AUTO_ENABLED_ANGLES_BY_RAIL as Record<string, readonly string[]>)[rail]!.includes(angle);
}
