# 画廊资源入口与投稿 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Replace the old resource recommendation entry with the live SuYan Gallery and add a logged-in, main-process-only submission flow for the current prompt image.

**Architecture:** Keep the existing WebContentsView-backed `GalleryWebView` and move it into an independently mounted main-view branch. Add a focused Electron main-process Gallery client that refreshes the existing account session, reads the selected library image, validates it by bytes, and calls a versioned Gallery desktop submission endpoint. Expose only a typed IPC method to React and show structured feedback in `PromptDetailDialog`.

**Tech Stack:** Electron + React + TypeScript + Vite + pnpm, existing AccountService/TokenManager, `electron.net.fetch`, Sharp, Zustand account state, Vitest.

## Global Constraints

- Access and refresh tokens remain in Electron main process memory and encrypted account storage; renderer receives only public account state and structured results.
- Renderer accesses desktop capabilities only through `window.suyanApi`; preload exposes a named method, never a generic invoke API.
- Image bytes are resolved in the main process and decoded by content; file extensions are not trusted.
- UI copy defaults to Simplified Chinese and is passed through `useLocale().t`.
- Preserve unrelated existing working-tree changes; do not reset, checkout, or rewrite unrelated files.
- After code changes, run the relevant type checks/tests and `pnpm package:win`; report the final executable and `resources/app.asar` timestamps.

---

### Task 1: Add failing unit coverage for Gallery submission normalization

**Files:**
- Create: `tests/unit/gallerySubmission.test.ts`
- Create: `electron/main/library/gallerySubmission.ts`

**Interfaces:**
- Produces `normalizeGallerySubmissionInput(input: unknown)` for title/prompt/negativePrompt/itemId validation.
- Produces stable Gallery submission error code mapping used by the IPC client.

- [x] Write tests for trimming title, preserving prompt text, rejecting blank title/item id, and rejecting overlong fields.
- [x] Run `pnpm vitest run tests/unit/gallerySubmission.test.ts` and confirm the new tests fail because the module is absent.
- [x] Implement the pure normalizer and error-code constants with project `AppError` conventions.
- [x] Run the focused test again and confirm it passes.

### Task 2: Implement the main-process Gallery client

**Files:**
- Modify: `electron/main/account/accountService.ts`
- Create: `electron/main/gallery/galleryApiClient.ts`
- Modify: `electron/main/library/imageFiles.ts` only if a narrowly scoped exported media-path helper is required
- Test: `tests/unit/gallerySubmission.test.ts`

**Interfaces:**
- `getCurrentGalleryAccessToken(): Promise<{ accessToken: string; userUid: string }>` remains main-process-only.
- `submitCurrentLibraryItemToGallery(input): Promise<{ submissionId: string; status: "pending" }>` reads the item and performs the network request.

- [x] Add an account-service helper that rejects unauthenticated sessions and refreshes expired local sessions before returning the access token.
- [x] Resolve the library item through `findLibraryItemById` and `resolveMediaAbsolutePath`; reject video/audio/missing media.
- [x] Read bytes, call Sharp metadata, normalize actual format and dimensions, and create one multipart image part.
- [x] POST to `https://guliacer.ggff.net/api/v1/desktop/submissions` with Bearer auth and form fields `title`, `prompt`, and `negativePrompt`.
- [x] Parse `{ ok, data }` / `{ ok, error }`, map HTTP/API failures to stable `GALLERY_*` codes, and never log credentials or prompt contents.
- [x] Add tests for response parsing and error mapping with mocked fetch/Sharp boundaries.

### Task 3: Wire the Gallery submission IPC

**Files:**
- Modify: `electron/shared/ipcChannels.ts`
- Modify: `electron/preload/index.ts`
- Modify: `src/types/suyanApi.ts`
- Modify: `electron/main/ipc/registerIpcHandlers.ts`

**Interfaces:**
- `window.suyanApi.submitToGallery(input)` returns `IpcResult<GallerySubmissionResult>`.
- IPC channel name: `gallery:submit`.

- [x] Add typed input/result/error contracts to `src/types/suyanApi.ts`.
- [x] Add the named channel and preload method.
- [x] Register the handler through `handleResult` so renderer receives `{ ok, data }` or `{ ok, error }`.
- [x] Validate the IPC input before calling the Gallery client and preserve the existing structured logger path.
- [x] Run `pnpm typecheck:electron` and the focused tests.

### Task 4: Add the “投稿” action to the detail dialog

**Files:**
- Modify: `src/features/library/components/PromptDetailDialog.tsx`
- Modify: `src/features/library/components/LibraryView.tsx`
- Modify: `src/components/LocaleProvider.tsx`

**Interfaces:**
- `PromptDetailDialog` receives `onSubmitToGallery` and renders it immediately to the left of `onShareGroup`.

- [x] Add local submitting/feedback state in the dialog and disable only the submission button while the request is active.
- [x] Send `item.id`, current `titleDraft`, `promptDraft`, and `negativePromptDraft`; do not send the group or create a ZIP.
- [x] Map `GALLERY_AUTH_REQUIRED`, `GALLERY_CONTRIBUTOR_REQUIRED`, image and network errors to localized messages.
- [x] Wire `LibraryView` to `window.suyanApi.submitToGallery` and pass the current item data.
- [x] Add Chinese/English translations for button, progress, success, login, permission, and failure messages.
- [x] Run renderer type checking and the targeted UI/static checks available in the repository.

### Task 5: Make the Gallery page the actual resource entry

**Files:**
- Modify: `src/features/library/components/LibraryView.tsx`
- Modify: `src/features/library/utils/sidebarEntries.ts` only for the final label/description if needed
- Test: add or update the smallest existing static/UI check covering `promptSites` mounting

- [x] Move the `promptSites` render branch outside the hidden lexicon container so it always mounts as the active main view.
- [x] Confirm no `PromptSiteRecommendationsView` is rendered by the resource entry.
- [x] Keep the existing GalleryWebView refresh, external-open, overlay and error behavior.
- [x] Run the focused renderer check and inspect the resulting diff for unrelated changes.

### Task 6: Version, verify, package, and prepare Gallery-side handoff

**Files:**
- Modify: `package.json` to the next development version after the current `0.4.5`.
- Modify: `docs/VERSIONING.md` only if the version table requires the new development entry.
- Create: `docs/releases/v0.4.6.md` only if required by the existing release-note checks.

- [x] Run `pnpm test`.
- [x] Run `pnpm typecheck`.
- [x] Run `pnpm package:win`; if an executable lock is encountered, follow the repository packaging rule and restart the packaged app after a successful build.
- [x] Verify `release/win-unpacked/素言.exe` and `release/win-unpacked/resources/app.asar` timestamps.
- [x] Review `git diff` and `git status` to ensure unrelated existing changes remain intact.
- [x] Deliver a copy-ready prompt for `W:\SuYan-Gallery` describing the Bearer token endpoint, identity mapping, contributor permission checks, multipart contract, response/error codes, and tests.

### Follow-up: 2026-11-24 desktop acceptance fixes

- [x] Independent application/content visibility blockers persist before native-view creation; snapshots never reveal hidden content.
- [x] Late prepare/capture results do not revive a view after unmount or guide closure.
- [x] A single suspended Gallery session preserves its current detail, scroll and SPA state across module switches.
- [x] Embedded suyan://import links use the desktop import pipeline; successful Gallery imports navigate to the material browser.
- [x] Portable singleton follows the configured data profile; repeated launches only restore/create the real main window.
- [x] Packaging restarts the visible GUI in the real portable directory; 293 full tests, two typechecks and 138 release-experience tests passed.
- [x] Fast package completed; 367 materials remain and library.json is unchanged; no previous data files are missing.
- [ ] Final native-window click/screenshot acceptance: Computer Use was stopped with Escape; not claimed as completed.
- [ ] Live account submission: Gallery POST /api/v1/desktop/submissions deployment remains outside this desktop task.
