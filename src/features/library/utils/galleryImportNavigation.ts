import type { SuyanApi } from "@/types/suyanApi";

/** A directory sync must never navigate; a successful Gallery import should. */
export function subscribeToGalleryImportNavigation(
  api: Pick<SuyanApi, "onExternalLibraryChanged">,
  onNavigateToMaterials: () => void,
): () => void {
  return api.onExternalLibraryChanged((data) => {
    if (data.source === "gallery") onNavigateToMaterials();
  });
}
