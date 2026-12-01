import manifest from "../components/releaseExperience.json";
import type { FeatureGuideId } from "../components/featureGuides";
export type ReleaseHighlight = { id: string; icon: "microphone" | "sliders" | "waveform" | "image"; title: string; description: string; guideIds: readonly FeatureGuideId[]; requiredTargets: readonly string[] };
export type ReleaseExperience = { schemaVersion: 1; version: string; updatedGuideIds: readonly FeatureGuideId[]; highlights: readonly ReleaseHighlight[] };
export const releaseExperience = manifest as ReleaseExperience;
const normalizeVersion = (version: string) => version.trim().replace(/^v/i, "");
export function getReleaseHighlights(version: string): readonly ReleaseHighlight[] {
  return normalizeVersion(version) === releaseExperience.version ? releaseExperience.highlights : [];
}
/** Preserve every unchanged/unknown tour; reopen only this release's explicitly revised tours. */
export function getGuideCompletionAfterOnboarding(completed: readonly string[], previousVersion: string | null, nextVersion: string): string[] {
  if (normalizeVersion(nextVersion) !== releaseExperience.version || (previousVersion !== null && normalizeVersion(previousVersion) === normalizeVersion(nextVersion))) return [...completed];
  const revised = new Set<string>(releaseExperience.updatedGuideIds);
  return completed.filter((guideId) => !revised.has(guideId));
}
