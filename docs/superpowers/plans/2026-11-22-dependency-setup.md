# Dependency setup completeness and layout implementation plan

> For agentic workers: execute these focused tasks with test-driven-development and verification-before-completion. Preserve the existing dirty worktree; no commit or release publication is part of this request.

**Goal:** Match the six cloud-drive dependency folders with six usable setup entries and replace the narrow right-column layout.

**Architecture:** Keep desktop operations on the existing preload whitelist. Put drive links and the access code in a horizontal strip, followed by a full-width auto-fit installation grid. Reuse module installers and separate upscale/speech inboxes, a real image-runtime probe for sharp, and the speech manager's loaded model count.

**Tech stack:** Electron 43.0.0, React 19.2.7, TypeScript 6.0.3, Vite 8.1.3, Vitest 4.1.9, pnpm 11.9.0.

## Acceptance contract and non-goals

- Entries appear in order: FFmpeg, sharp, NSFW, Real-CUGAN, Real-ESRGAN, sherpa-onnx speech models, with the original numbered drive folder names.
- Drive URLs stay unchanged; Baidu code remains hoc9.
- FFmpeg and NSFW retain signed offline import. CUGAN uses supported original ONNX files in the inbox root. ESRGAN prefers its complete official ZIP; model-only bin/param files do not replace the executable and DLL.
- sharp is bundled and gets a real checkModuleInstalled("image-runtime") result, with distinct checking, missing and failed states; no misleading generic ZIP importer.
- Speech keeps its own inbox and signed import chain; reuse its loaded count rather than adding another startup scan.
- At 390/700/937/1280 px, entries and controls remain accessible without horizontal overflow. A narrow settings pane in a wide window remains single-column.
- Keep guide anchors, structured feedback, busy locking, localization and user data intact.
- No dependency upgrade, new framework, remote service, data migration, Git commit or public Release.
- Continue the existing development version 0.4.5, above the frozen public version 0.4.4.

## Task 1: Reproduce missing entries and constrained layout

File: tests/unit/dependencySetupPanel.test.ts.

- [ ] Add rendering assertions for six ordered data-dependency-kind markers, original folder names, full-width auto-fit grid, sharp's initial checking state and supplied speech count.
- [ ] Run before production changes:

```powershell
pnpm test -- tests/unit/dependencySetupPanel.test.ts
```

Expected: new assertions fail because the old page has only two explicit imports and grouped model inboxes.

## Task 2: Implement the six-entry setup panel

Files: src/features/library/utils/dependencyDownloads.ts; src/features/library/components/DependencySetupPanel.tsx; src/components/LocaleProvider.tsx.

- [ ] Declare six entries with exact labels, numbered folder names, supported formats and module IDs.
- [ ] Render the drive strip then grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))], using existing tokens and Button/Capsule components.
- [ ] Check sharp through the real bridge:

```typescript
const result = await window.suyanApi.checkModuleInstalled("image-runtime");
```

- [ ] Keep FFmpeg/NSFW local import and per-engine inbox actions. Put the two real inbox paths below the cards rather than repeating long paths.
- [ ] Add English strings for new interface copy; retain actual drive folder and model filenames.
- [ ] Rerun the focused test; expect all assertions to pass.

## Task 3: Reuse the speech manager's installed count

Files: src/features/prompts/todos/components/AsrModelManager.tsx; src/features/library/components/ModuleManagementDialog.tsx.

- [ ] Add optional onInstalledCountChanged; invoke it from the existing asrModels result.
- [ ] Pass the count into DependencySetupPanel as asrInstalledCount. Retain refreshKey and onPathsLoaded.
- [ ] Confirm guide anchors and both signed speech import routes remain intact.

## Task 4: Verify rendered interaction and layout

File: scripts/check-module-download-notice-ui.mjs.

- [ ] Replace the obsolete notice-only harness with the production panel and complete IPC-boundary fixtures.
- [ ] Check exact drive/clipboard operations, both module imports, upscale/speech open and scan, sharp missing and failed states, structured errors and busy locks.
- [ ] Measure columns and overflow at 390/700/937/1280 px plus a 560 px pane in a 1280 px viewport. Capture Chinese/English and light/dark screenshots.
- [ ] Run the harness using installed Playwright Core, pnpm typecheck and pnpm test; collect actual results.

## Task 5: Deliver the fast Windows package

- [ ] Verify package-win.cjs preserves data/logs; record a before/after inventory without changing user data.
- [ ] Run pnpm package:win for directory output only.
- [ ] Verify release/win-unpacked/素言.exe and resources/app.asar timestamps and embedded current renderer strings. Restart the application if packaging closed it.
- [ ] Report implementation, validation totals and actual artifact update time.
