> [!IMPORTANT]
> **Original project / 原项目地址: https://github.com/guliacer/SuYan**
>
> **Read before forking, modifying, packaging, or publishing. Open source is not permission to steal.**
> Anyone may fork, study, modify, and share modifications free of charge. Do not sell this project or modified versions by extracting, renaming, or repackaging them, or put them behind paid downloads or paid unlocks. Do not present others' work as your own original work.
> Every original or derivative release must identify **Original project: https://github.com/guliacer/SuYan** in the first visible block of its repository README, release notes, and download page. Keep the original author credits, copyright notices, and license file; clearly identify modifications. Do not hide, collapse, replace, remove, or move the attribution to the bottom.
> These project collaboration and release rules must remain at the top and must be read by AI assistants, developers, fork maintainers, packagers, publishers, and users. They must not be skipped, ignored, removed, or omitted from summaries. Software license terms remain in LICENSE.

<div align="center">

# SuYan 素言

[简体中文](./README.md) | **English**

**A local-first AI prompt, image, and creative-material manager**

Keep artwork, videos, prompts, categories, tags, and creative plans together so they are easy to find, reuse, organize, and share.

**Project website:** [https://suyan.guliacer.dpdns.org](https://suyan.guliacer.dpdns.org)

[GitHub](https://github.com/guliacer/SuYan) · [Features](#features) · [Quick start](#quick-start) · [Changelog](#changelog) · [FAQ](#faq)

**Free forever · MIT licensed · No paid activation**

## Download options

| Source | Available version | Notes |
| --- | --- | --- |
| [GitHub Release v0.5.1](https://github.com/guliacer/SuYan/releases/tag/v0.5.1) | `v0.5.1` | Current stable release; installer and portable ZIP |
| [Baidu Netdisk](https://pan.baidu.com/s/1clGqo2sebMwzt3WhwESWQA) | `v0.5.1` both packages + optional components | Extraction code: `bf8y` |
| [Quark Drive](https://pan.quark.cn/s/5d22e38ac71a) | `v0.5.1` both packages + optional components | View and download directly |

> Note: v0.5.0 and earlier were four-package releases, kept as historical versions. Starting with v0.5.1, official releases provide just an installer and a portable ZIP, neither with optional components. When needed, download optional component packages from the cloud drives above and install them yourself.

<br />

<img src="./photo/readme/library.png" alt="SuYan library" width="100%" />

</div>

> SuYan stores materials, prompts, settings, and logs locally by default. Sign-in is used for identity, authorship, and account-verified imports; it is not cloud sync. Local work created before sign-in is not automatically uploaded or claimed.

## Features

### Local library

- Browse images, videos, and grouped artwork in a responsive masonry or grid / list view.
- Search titles, filenames, prompts, categories, and tags; filter by favorites and sort by time, size, or random order.
- Edit positive / negative prompts, copy text or images, favorite items, manage categories and tags, record model information, and keep multiple artwork files per prompt group.
- Keep the original artwork first in a group; later imports are appended by import time.
- Recover gracefully when thumbnails are missing, generating, or failed by waiting or falling back to the original media.

<img src="./photo/readme/library.png" alt="Library browsing" width="100%" />

### Directory browsing

- Browse and organize materials in a hierarchical directory tree: create, rename, drag to regroup, and toggle whether to include subdirectories.
- Directory mode shows the current folder as masonry, grid, or list, with search, filters, sorting, and batch actions to select, move, tag, export, or remove indexes.
- The material count sits just above the action buttons, while the tile-size control lives below the action row in the detail panel, taking no extra space.
- Select an item to review its details and edit prompts and tags on the right; double-click for a focused view with a large image and a thumbnail strip for quick switching, plus direct copy, favorite, and export actions.
- The prompt panel can expand to show the full prompt, and its width is draggable so more content fits on screen.

<img src="./photo/readme/directory-browse.jpg" alt="Directory browsing: folder tree and masonry materials" width="100%" />

<img src="./photo/readme/directory-viewer.jpg" alt="Directory browsing: focused viewer and detail panel" width="100%" />

<img src="./photo/readme/directory-prompt.jpg" alt="Directory browsing: expanded prompt detail panel" width="100%" />

### Import, batch processing, and export

- Import local images / videos, paste clipboard images, read Word documents, import share ZIPs, or parse supported web share links.
- Mount existing media folders as external indexes without copying or deleting the original files. Watch, re-locate, rescan, and clean missing indexes when needed.
- Batch-select, copy, delete, deduplicate, compress images, and compress videos.
- Export runs with progress in the background so the main UI remains usable; import and export dialogs remember the last folder.
- Prompt share packages can include the selected works' related category and tag knowledge, groups, and covers.
- Export filenames include the app name, version, content type, and timestamp.

<img src="./photo/readme/import-menu.png" alt="Import options" width="100%" />

### AI assistant

- Configure providers, models, and rules independently for category recognition, tag recognition, prompt optimization, translation, image reverse prompting, and generation.
- Added Ollama local-model support for AI analysis, allowing compatible models to run without an API key; model capabilities and connection status are shown in Model Settings.
- Analyze categories and tags from either the prompt or artwork. Model selectors use the provider's actual model IDs and remember each action's preferred model and analysis source.
- Organize prompts by subject, scene, composition, lighting, and style. Local rules constrain AI results so visual attributes are not treated as categories and unsupported tags are not invented.
- Use **Organize** beside AI tags to merge synonyms, group unorganized tags, classify entities, and correct wrong groups with preview, confirmation, and undo.
- Export AI settings normally, with a password, or with account verification. Account-verified backups can only be imported after the same account is verified.

<img src="./photo/readme/ai-settings.png" alt="AI model and rule settings" width="100%" />

<img src="./docs/assets/v0.4.0-ollama.png" alt="Ollama local-model support" width="100%" />

> AI endpoints and API keys are user-provided. Browsing, editing, local lexicons, import, and export remain available without an AI configuration.

### Creative canvas

- Edit prompts and call configured image / video models inside the app.
- Fit generated artwork to the available canvas area; copy, favorite, export, regenerate, or add results to the local library.
- The generated-artwork panel keeps every image from every prompt batch, places the newest result first, and provides an internal scroll area for older works.
- Collapse and restore the parameter panel. Canvas backgrounds can follow the theme, use the classic white style, or use a custom color or image.
- Generation mode adds scanning, energy-field, particle, and completion effects while the idle canvas stays restrained.
- Use reference images, clipboard paste, quick model switching, and structured generation errors.

<img src="./photo/readme/canvas.png" alt="Creative canvas" width="100%" />

<img src="./docs/assets/v0.4.0-canvas.png" alt="Creative canvas with generated-artwork panel" width="100%" />

### Ideas and tasks

- Save text-only prompts, workflows, configuration notes, and GitHub project notes without needing an artwork file.
- Rich text, variables, categories, tags, favorites, drag sorting, copy, import, and export are supported.
- Tasks support projects, subtasks, priority, progress, tags, archives, and quick creation.
- The monthly calendar supports single-day-off, alternate-week, and two-day-off schedules. Workdays, rest days, holidays, and make-up workdays can be queried and adjusted manually.
- Export all tasks or only selected tasks.

<img src="./photo/readme/ideas.png" alt="Ideas library" width="100%" />

<img src="./photo/readme/todo.png" alt="Task center" width="100%" />

### Accounts and authorship

- Uses real OIDC Authorization Code + PKCE authorization through [Guli Identity](https://auth.guliacer.dpdns.org).
- Email registration / sign-in, Google, GitHub, Linux.do, and device-code flows complete in the system default browser. SuYan never receives provider passwords or a `client_secret`.
- Link multiple sign-in methods. After authorization, confirm whether to use the current or new account's name and avatar, or enter custom profile details.
- New generated or imported works can record the signed-in account. Older local works are not automatically synced; detail and batch views provide explicit sync actions with confirmation before replacing existing authorship.
- Local linked works follow a new avatar after the account profile changes; share packages can retain author information.
- Tokens are protected by the operating system secure store in the Electron main process.

### ComfyUI, web assistant, and resources

- A local receiver listens on `127.0.0.1:9477` and accepts images, prompts, negative prompts, titles, and generation methods from ComfyUI.
- ComfyUI PNG prompt / workflow metadata is parsed automatically and uses the same local import path.

#### ComfyUI quick save

Install and enable [ComfyUI-GuliNodes](https://github.com/guliacer/ComfyUI-GuliNodes). When an image finishes generating in ComfyUI, click the SuYan icon above the canvas to send the image and its associated prompt to SuYan for quick saving.

Start SuYan before the first use and keep it running. After a successful send, the image is added to the SuYan library together with its prompt, negative prompt, title, and generation method; prompt / workflow metadata embedded in the ComfyUI PNG is parsed automatically as well.

If sending fails, make sure SuYan is running, ComfyUI can access `127.0.0.1:9477`, and ComfyUI-GuliNodes is installed and enabled.

<img src="./photo/readme/comfyui-quick-save.png" alt="Click the SuYan icon in ComfyUI to quick-save an image" width="100%" />

<img src="./photo/readme/comfyui-saved-detail.png" alt="A ComfyUI image and prompt saved in SuYan" width="100%" />

#### Generation completion notifications

When you need to step away from your computer, use [TapRelay](https://github.com/guliacer/TapRelay/releases) to send generation-complete notifications to your phone. Download TapRelay, follow its setup instructions to connect your devices, then return to SuYan's creative canvas and turn on the notification button below the canvas before starting generation.

When the generation task finishes, SuYan sends a completion notification through TapRelay to the connected phone. The notification includes the completion status and basic task details. Keep TapRelay available and make sure the connection between your phone and computer is working before use.

<img src="./photo/readme/generation-notification-toggle.png" alt="Enable generation completion notifications in the SuYan canvas" width="100%" />

<img src="./photo/readme/generation-notification-phone.jpg" alt="A generation completion notification received on a phone" width="100%" />

- The web assistant provides a controlled web workspace and site directory for common creative websites.
- Resource recommendations focus on maintained model, tool, prompt, and creative-resource links; expired entries are removed or updated.

### Content rating and optional components

- Local NSFW rating, default blur, temporary reveal in detail, and batch re-rating are supported.
- FFmpeg and the local NSFW runtime are optional components. Fixed download locations, signed manifests, and file hashes are verified before installation.
- The app does not package personal media, accounts, settings, or logs.

### Appearance, language, and guidance

- Translucent glass title bar and sidebar, with independent accent, secondary, tertiary, navigation, background, and workspace colors.
- Canvas backgrounds, sidebar entries, layout, and always-on-top state persist locally.
- Simplified Chinese is the default UI language; switch to English in System Settings. User prompts, tags, categories, and material content are not automatically translated.
- First-use guidance covers each page's real controls, including import methods, prompt cards, canvas parameters, AI connections, system settings, and window controls.
- Image viewing includes a restrained particle effect; dialog feedback, negative-prompt extraction, newline-aware document import, and system-settings layout were also refined.
- Automatically check official GitHub releases and choose update now, remind later, or ignore this specific version. Later stable releases still trigger reminders.

<img src="./photo/readme/system-settings.png" alt="System settings" width="100%" />

## Quick start

### Use a release build

The current stable release is [v0.5.1](https://github.com/guliacer/SuYan/releases/tag/v0.5.1) (2026-12-12). See the [changelog](#changelog) for changes since the previous public release, v0.5.0.

Starting with v0.5.1, official releases provide just two packages — an installer and a portable ZIP — neither with optional components. If needed, download optional component packages from the Baidu or Quark cloud drives above and install them yourself:

| Format | Download |
| --- | --- |
| Installer | [Download](https://github.com/guliacer/SuYan/releases/download/v0.5.1/SuYan-v0.5.1-Installer.exe) |
| Portable ZIP | [Download](https://github.com/guliacer/SuYan/releases/download/v0.5.1/SuYan-v0.5.1-Portable.zip) |

- **Neither package includes optional components**: They include the Electron, sharp/libvips, Rust Core and speech runtime required to run the app, but not FFmpeg, NSFW, upscaling or speech models.
- **Install dependencies yourself**: If needed, download FFmpeg, local NSFW (with ONNX Runtime), Real-CUGAN, Real-ESRGAN or sherpa-onnx speech model packages from the cloud drives below and install them yourself following the component instructions. Online image generation requires your own service configuration.
- **Fixed dependency references**: All dependency links come from a single `dependency-sources.json` manifest bundled with the app, with fixed copies on the [GitHub asset release](https://github.com/guliacer/SuYan/releases/tag/dependency-sources) and the update source. Link changes update only those two locations — no app reinstall needed.

Mirror downloads are available from cloud drives (the same folder holds the `v0.5.1` installer, portable ZIP and optional component packages):

- [Quark Drive](https://pan.quark.cn/s/5d22e38ac71a): choose the installer / portable format by filename, or download a component package.
- [Baidu Netdisk](https://pan.baidu.com/s/1clGqo2sebMwzt3WhwESWQA): extraction code `bf8y`.

GitHub uses English asset filenames while the mirrors retain Chinese names. Verify downloads with the channel's [SHA256SUMS.txt](https://github.com/guliacer/SuYan/releases/download/v0.5.1/SHA256SUMS.txt); version information and verification reports are included. Packages contain no personal materials, account credentials, API keys, settings, or logs.

Run the installer and choose an installation directory, or extract the portable ZIP to a writable directory and run `素言.exe`. The app creates local `data\` and `logs\` folders on first launch. Before upgrading, quit SuYan and copy the complete existing `data\` folder outside the application directory; restore it after upgrading as needed.

## Data and privacy

- Managed materials live under `data\library\`; logs live under `logs\`. External materials keep only relative indexes under registered roots.
- API keys and account tokens are not written to the README, installer, or logs. Logs are sanitized and do not contain full prompts, image bytes, or credentials.
- The library, ideas, tasks, lexicons, and settings are local by default. Sign-in is not cloud sync and does not upload older local work.
- Before upgrading or uninstalling, exit the app and copy the entire `data\` folder outside the app directory. A share ZIP contains selected works, not a complete backup.

## Changelog

### v0.5.1 (2026-12-12 / current stable release)

Changes since `v0.5.0`:

- **Gallery submissions**: Show the server's actual outcome — pending review or published — and stay compatible with older receipts; when the result is unconfirmed, ask users to check Gallery first to avoid duplicate submissions.
- **Creative canvas**: Panels and the prompt area adapt to window size; large previews show one generation prompt with separate prompt and image copy actions.
- **Library browsing**: Add persistent NSFW sorting; large previews show every photo in a prompt group with image counts and sequential navigation.
- **Prompt editing**: Preserve the negative prompt's expanded state when pasting, keeping the parameter section in place.
- **Delivery**: Official releases ship just an installer and a portable ZIP without optional components; optional components are downloaded from the cloud drives and installed by the user. Dependency links use fixed references, so updates need no reinstall.
- Minor page refinements.

[Full release notes](docs/releases/v0.5.1.md).

### v0.5.0 (2026-12-09 / historical release)

Changes since `v0.4.6`:

- **Project and Gallery access**: Add the project site to About and first-run guidance, and support SuYan-account sign-in to Gallery with authorization return.
- **Accounts and feedback**: Unify security and app records, browser account management, and account-isolated backups; attach logs to web feedback and show replies and unread status in the inbox.
- **Analysis and imports**: Analyze categories and tags together, and correct ComfyUI image metadata import priority.
- **Canvas and local inference**: Add 5:4 and 4:5 ratios, improve KVMem and Strata compatibility, and extend inference requests to 300 seconds.
- **Updates and browsing**: Check across versions and choose from four Windows packages, with a more compact release history and refined browsing layouts.

[Full release notes](docs/releases/v0.5.0.md).

### v0.4.6 (2026-12-01 / previous stable release)

Compared with the previous public release, `v0.4.4`, this version includes the unpublished 0.4.5 development work. See the [full release notes](docs/releases/v0.4.6.md) or [source comparison](https://github.com/guliacer/SuYan/compare/v0.4.4...v0.4.6).

- **Global voice input and local recognition**: Customize a global shortcut to dictate into Ideas, Tasks, or a focused field in another app. Install, import offline, or switch local speech models, with recording, conversion, and failure feedback.
- **SuYan Gallery and artwork submission**: Open the live Gallery from Resources while retaining details and scroll position across module switches. Open in SuYan returns to the material browser after import. Submit the current effect image with the edited title, prompt, and negative prompt, with sign-in, eligibility, and timeout feedback.
- **Creative canvas presentation**: Bring the Gallery starfield into the canvas, retain pointer-following particles, add painting / viewing animations and restrained light particles, and present generated artwork in a coordinated frame.
- **Continuous asset viewing**: Refine copy, editing, and processing actions, retain panel state and prompt-editor height, and restore the directory grid position when returning from the viewer.
- **Ideas and task organization**: Put newly created entries first and reveal them automatically while preserving filters, ordering, and existing manual organization. Quick task entry and dictation create concise titles while retaining full descriptions.
- **Account sessions and portable startup**: Refine direct authorization for email, Google, Linux.do, and GitHub, background renewal, and concurrent token persistence. Reject late authorization results after logout or cancellation. Isolate portable instances by their actual data directories and restore the main window on repeated launch.
- **Version guidance, update reminders, and minor page refinements**: Add version-matched Chinese and English guidance while retaining completed unchanged tours. Check official releases automatically; ignoring one specific release does not suppress later versions.

Verification scope: all four packages passed archive consistency, ASAR integrity, and SHA-256 checks. Full-component packages passed FFmpeg execution and offline NSFW inference. Full desktop sign-in with real accounts, long-term session retention, and live submission still need end-to-end verification; submission requires sign-in, eligibility, and an available Gallery service.

### v0.4.4 (historical version)

Compared with `v0.4.1`, this release focuses on directory browsing, asset details, and image viewing.

- **Directory browsing**: Added a dedicated directory workspace with a directory tree, batch grouping, filtering, sorting, zooming, and descendant-folder control.
- **Image viewing**: Added immersive mode with a frosted-glass background, hides the title bar only while immersive, and allows the prompt panel width to be dragged.
- **Asset details and viewing actions**: Integrated asset details, viewer actions, and bottom controls so browsing, filtering, zooming, and prompt reading work as one flow.
- **Minor page refinements**: Unified toolbars, control placement, panel-state handling, and directory-browsing guidance to reduce persistent clutter and improve behavior across window sizes.

### v0.4.1 (historical version)

Compared with `v0.4.0`, this release completes image upscaling, task planning, and account experience.

- **Image upscaling workspace**: Added a Real-CUGAN and Real-ESRGAN workflow with queued jobs, result comparison, runtime management, and export settings.
- **Inspiration and task planning**: Grouped creative tools under Inspiration and added a focused Today view for tasks.
- **Optional weather**: Let the task page show weather by location, with no repeated prompts after skipping setup.
- **Resource catalog**: Removed the discontinued Wisart site from the web assistant, recommendations, and bundled screenshots; old selections fall back to the default site.
- **Experience**: Improved sign-in feedback, location-name display, dialog layouts, module management, canvas controls, and localized text.
- **Fixes**: Fixed garbled Chinese text on the delete page and added a reprocess action for paused tasks.

### v0.4.0 (historical release)

This release is published as `v0.4.0`. GitHub Releases and both mirror drives provide the same four Windows packages.

**New features**

- **Ollama local-model AI analysis**: Added Ollama support for local image and prompt analysis, with model capabilities and connection status in Model Settings.
- **Particle effect for image viewing**: Added a restrained particle visual treatment when viewing artwork to add spatial depth without distracting from the image.
- **Generated-artwork panel**: Added a right-side gallery to the creative canvas that keeps every result from every prompt batch, puts the newest result first, and supports internal scrolling, hiding, and width adjustment.
- **Release onboarding**: New installations and upgrades show a one-time version guide with the main changes and the data-backup reminder.

**Improvements**

- Refined dialog feedback so messages feel lighter and more natural while remaining clear.
- Improved automatic negative-prompt extraction for more reliable handling of complex prompts.
- Improved document-import recognition so text split across lines is parsed correctly.
- Refined the creative-canvas background, creation core, and reveal animation so the canvas and gallery share the same misty theme.
- Refined System Settings layout by reducing unused space and aligning theme, language, proxy, and other controls.

### v0.3.8 (historical release)

Compared with `v0.2.10`, this release adds accounts, idea management, web assistance, and local content rating while improving the creation, organization, and backup workflows.

**New features**

- **Accounts and ownership**: Added real OIDC + PKCE browser authorization for email, Google, GitHub, Linux.do, and device-code sign-in. Multiple login methods can be linked, with confirmation for display name, avatar, and work ownership.
- **Idea library and tasks**: Added storage and organization for plain-text ideas, prompts, workflows, and configuration notes, with categories, tags, variables, favorites, drag ordering, import / export, and calendar planning.
- **Web assistant**: Open Doubao and other creative sites inside the app to reduce context switching, with a controlled web workspace and site directory.
- **Themes and sidebar management**: Added coordinated theme colors, navigation and canvas appearance settings, and controls to show, hide, and organize sidebar entries.
- **Local content rating**: Added an optional local NSFW model component for sensitive-content detection, default blur, temporary reveal in detail, and batch re-rating. Other configured detection modes remain available when the component is not installed.
- **ComfyUI quick save**: With ComfyUI-GuliNodes, send a completed image and its prompt to SuYan for archiving with one click.
- **TapRelay completion notifications**: Send generation success or failure status to a phone through TapRelay when you need to leave the computer unattended.
- **Page-specific guidance**: First entry to each feature page provides skippable, repeatable help focused on the real controls, including imports, prompt cards, the canvas, AI connections, system settings, and window controls.

**Improvements**

- Improved most page layouts, responsive behavior, unified dialogs, and navigation visuals so controls remain usable at different resolutions.
- Improved the creative canvas with adaptive presentation, theme-aware backgrounds, collapsible parameters, and generation effects.
- Improved AI analysis and management, including prompt optimization, translation, reverse prompting, category and tag detection, and constrained consolidation.
- Improved AI / API settings with multiple providers, endpoint model discovery, per-action model and analysis-source preferences, and settings backup import / export.
- Refreshed resource recommendations with image-generation services and model entry points that offer free trials or free quotas, while retaining relevant usage conditions.
- Improved large-library backups with volume splitting, multi-volume import, bundled category and tag libraries, background progress, and remembered folders.
- Also improved thumbnail fallback, original-image ordering, image copying, sanitized structured logs, failure diagnostics, and four Windows release packages.

**This release also fixes**

- Manual tags entered in the prompt detail view are preserved instead of being removed by the stricter AI tag filter.
- Adding, removing, or renaming a manual tag now uses the same normalized save path and keeps duplicate, empty, and over-limit values under control.
- Prompt editing and prompt creation no longer wrap the rich-text editor and its toolbar in a label element, so arrow keys stay in the editor instead of jumping to the first toolbar button.
- Added regression coverage for manual tag persistence and rich-text editor focus structure.

### v0.2.10

- Added mounted material folders, built-in canvas generation, configurable analysis sources, prompt-site adapters, and resource recommendations.
- Improved sharing, data placement, menus, drag grouping, native dialogs, category / tag analysis, AI error feedback, and layout.

## FAQ

<details>
<summary><b>Is SuYan paid?</b></summary>

No. It is MIT licensed and free to use. Download from [GitHub Releases](https://github.com/guliacer/SuYan); report paid installers or activation services via [Issues](https://github.com/guliacer/SuYan/issues).

</details>

<details>
<summary><b>Can I use it without AI?</b></summary>

Yes. Browsing, search, editing, copying, favorites, import / export, lexicons, and tasks work locally. AI analysis, online generation, web parsing, and some web features need network access or configured services.

</details>

<details>
<summary><b>Does sign-in automatically sync older work?</b></summary>

No. Older local works stay local. New work can be associated after explicit confirmation, and replacing existing authorship requires another confirmation.

</details>

<details>
<summary><b>Why does third-party sign-in open the browser?</b></summary>

That is the real OIDC authorization flow. SuYan starts a PKCE request and does not collect Google, GitHub, or Linux.do passwords. The browser returns to the app through `suyan://oauth/callback`.

</details>

<details>
<summary><b>How do I back up before an upgrade?</b></summary>

Exit the app and copy the entire `data\` folder outside the app directory. A share package is for exchanging selected works and is not a full backup.

</details>

<details>
<summary><b>How should I report a problem?</b></summary>

Use **Export Logs** in the app, then open a [GitHub Issue](https://github.com/guliacer/SuYan/issues) with the reproduction steps, expected result, actual result, and app version. Review exported attachments before sharing them.

</details>

## Contributing and license

Bug reports, feature ideas, and UX feedback are welcome. Include the version, operating system, reproduction steps, expected result, and actual result when possible.

SuYan is released under the [MIT License](./LICENSE). It uses open-source projects including Electron, React, Vite, TypeScript, Zustand, Lucide, JSZip, Sharp, Chokidar, openid-client, Vitest, and electron-builder. Exact versions and licenses are tracked in [package.json](./package.json) and [pnpm-lock.yaml](./pnpm-lock.yaml).

<div align="center">

**Made with ❤️ by SuYan 素言**

</div>
