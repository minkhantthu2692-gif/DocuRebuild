# ROADMAP.md — DocuRebuild status and next work

This is the short, current roadmap for the Windows x64 desktop release.
`docs/archive/roadmap-detailed.md` keeps the detailed phase-by-phase history;
`PROJECT_MEMORY.md` records architecture and handover context.

Last updated: 2026-12-03 (v1.1.8 built and smoke-tested from the current tree;
it adds optional source-page verification to text reconstruction and a
persistent source-page-list toggle. It sits on 1.1.7's floating text
reconstruction panel with local cache and history, 1.1.6's Word-like editor
colours, floating translator with local cache, history and a 183-language
picker, simpler global AI task routing and the single glass-blur slider, plus
the AI Assistant panel, workspace Full View, the source-viewer Hand tool and the
smaller desktop payload from 1.1.5. The rebuilt 1.1.8 package adds a contextual
selection formatting toolbar and per-selection font size with Markdown/DOCX/PDF
export support. No GitHub release asset has been published.
v1.1.4 remains the latest published release from tag `v1.1.4` at commit
`6d17b57`; v1.1.1 remains available. All `01_MUST_HAVE` and `02_SHOULD_HAVE`
prompt-pack tasks are complete; the quick-win regression audit found no defect;
optional tasks 01, 03 and 05 are evaluated, task 01's approved read-only
cross-page review is implemented, task 04 is applied and verified, task 02
(PaddleOCR) is evaluated with a decision not to implement, installer locale
trimming cut the build from 204.19 to 195.92 MB, 1.1.3 added the
equation-extraction LaTeX normalisation, 1.1.4 shipped the recorded OCR
cancellation/stale-run fix, and 1.1.8 adds evidence-bound visual verification of
reconstructed text. Status docs and the paste-ready handover are refreshed in
`CONTINUE_PROMPT.md`).

## Release status

**DocuRebuild 1.1.8 is the current Windows x64 release candidate and has no
GitHub release asset.** The installer, bundled OCR, local database/storage, BYOK
AI, backup/restore and export are implemented and verified. Everything labelled
*Complete* in the 1.x MUST HAVE table, the 1.1.5/1.1.6 editor and AI
improvements, the 1.1.7 reconstruction panel and the 1.1.8 source verification
ship in `DocuRebuild-1.1.8-setup.exe`.

Its installer is `dist/desktop-installer/DocuRebuild-1.1.8-setup.exe`
(201,357,069 bytes, 192.03 MiB, SHA-256
`42934EC83321E16AFE4B1DD92051306F2428668E556ECD11800747944D4267F4`). The
packaged `win-unpacked` build reported version 1.1.8 and passed all 12
`npm run smoke:desktop` steps in 18 s. The release adds optional source-page
verification for reconstruction, with OCR-matched cropping, image-capable model
validation and no cross-page fallback, plus the persistent source-page-list
toggle. Full install -> uninstall -> reinstall QA was not repeated because a
user 1.1.7 installation is present on this machine; the packaged payload smoke
passed and the NSIS installer built without signing configured.

**The latest published release remains
[v1.1.4](https://github.com/minkhantthu2692-gif/DocuRebuild/releases/tag/v1.1.4)
from tag `v1.1.4` at commit `6d17b57`.** Its installer is
`dist/desktop-installer/DocuRebuild-1.1.4-setup.exe` (205,449,910 bytes, 195.93
MB, SHA-256
`38F29388F64DF555BF9C46DBDBC094CE2868FE4DE84BE619B212FD9837758DD6`); the uploaded
asset was re-downloaded anonymously and matched that size and hash. It adds OCR
cancellation and stale-run recovery on top of 1.1.3. The installed build passed
12/12 desktop smoke steps in 13 s, and install -> smoke -> uninstall (project data
retained) -> reinstall was verified on Windows 11 x64.

**The local 1.1.7 installer is**
`dist/desktop-installer/DocuRebuild-1.1.7-setup.exe` (201,349,405 bytes, 192.02
MiB, SHA-256
`CCC9550FB48BF44B64C1C0444DA6254AB0031E1956253FA3E245F7883F36BE6E`); its
packaged build passed 12/12 smoke steps in 14 s. It is not published.

## 1.1.8 release contents

**Source-page verification for reconstruction.** The reconstruction panel gained
an advanced, default-off option that attaches only the open source page to the
`reconstruction` request. The backend reads that page's latest successful,
non-stale OCR run, normalizes the selected text, finds matching OCR blocks by
direct containment or a conservative similarity floor, and crops their bounding
box with padding. If no safe match exists it sends the full active page, never
another page. The crop is a bounded RGB JPEG (1600 px maximum). The prompt tells
the model to compare the visual source, repair only what is legible, preserve
numbers, terms, equations and meaning, and mark uncertain readings instead of
inventing them. The exact routed model must accept image input; the UI checks
the model catalogue, the backend refuses with `ai_model_missing_vision`, and no
fallback model is silently substituted. The source fingerprint (page, display
asset, page update time, OCR run and crop) is folded into the cache context hash,
so text-only and visual results never share entries. Images are request-only and
are not stored in cache or history. Streaming adapters support OpenAI-compatible,
Ollama, Anthropic and Gemini image shapes.

**Persistent source-page list.** A compact Source panel toolbar button hides and
restores the thumbnail rail. The rail stays mounted, keeps its scroll position
and the active page, and the viewer expands into the freed space. The
`sourcePagesVisible` preference persists with the workspace layout. Tooltip,
pressed state and accessible labels are present in English and Burmese.

Current tree verification: 520 backend tests, 76 web files / 455 web tests,
typecheck, lint and production build clean. The packaged build passed 12/12
smoke steps in 18 s. The full install/uninstall/reinstall sequence was not run
because a 1.1.7 installation is present; no GitHub release asset has been
published.

## 1.1.7 release contents

**AI Assistant panel.** The editor toolbar opens a resizable right-side chat
that reuses the existing BYOK providers and dynamic model lists, with streaming,
Stop/Copy/Retry/Regenerate, an English/Burmese reply preference, project-local
sessions and history, six editable prompts, and validated attachments. Assistant
sessions and messages live in the project database (schema migration 12), so they
survive a restart and travel with project backups. Repeated questions can reuse a
labelled cached answer: local similarity checks text, language, model,
attachments and recent context first, and only an uncertain band may send up to
five candidate questions to the configured model; saved answers are never sent,
paid connections never make that hidden call, and **Retry with real AI** bypasses
the cache. Entries expire after 30 days, cap at 200 per project and can be
cleared. Current tree: 516 backend tests, 76 web files / 451 web tests,
typecheck, lint and production build clean. The packaged assistant build passed
12/12 smoke steps in 17 s (run from an isolated profile copy because a
user-installed instance held the normal profile lock), and a live check opened
the assistant panel, called the packaged sessions API (HTTP 200), listed all six
prompts and inserted one. No live provider stream was exercised in the disposable
profile; streaming and cache behaviour are covered by tests. Included in 1.1.7.

**Floating text reconstruction.** The editor toolbar also opens a draggable,
resizable reconstruction panel for damaged or incomplete text. Accurate,
grammar/spelling and context-based modes repair OCR errors without translating;
optional custom instructions and a bounded surrounding-document context refine
the request. Results stream with Stop and Retry with real AI, can be reviewed in
a side-by-side diff, and are copied, accepted as the working original, appended
to the document or used to replace the selection; the editor is never changed
until the user chooses Insert or Replace selection and every edit stays
undoable. Exact/normalized/near-identical results are reused from the project
database without an AI call; the cache identity includes mode, instructions,
context hash and model, entries expire after 30 days, cap at 500, and searchable
history is cleared independently. Text over the 1,000-character default limit is
refused or processed in ordered parts, never truncated. Project schema migration
14 adds the cache and history tables. Current tree verification after this work:
516 backend tests, 76 web files / 451 web tests, typecheck, lint and production
build clean. The 1.1.7 installer includes the panel and passed all 12 packaged
smoke steps in 14 s; no GitHub release asset has been published.

**Workspace Full View.** A new workspace button and `F11` switch the Electron
window to native full screen, hiding the Windows taskbar and the app status bar.
The app header stays visible and offers **Exit Full View** away from the
workspace. A new **Open projects in Full View** appearance setting pre-configures
workspace opens; the button and `F11` still toggle it at any time. The renderer
uses a narrow, sender-validated IPC method to request the native state and a
state-change subscription to follow OS/Escape exits; no generic IPC bridge was
added. In a plain browser the same controls fall back to the standard Fullscreen
API. At the Full View build: 476 backend / 61 web files / 372 web tests,
typecheck, lint and production build clean. A fresh local installer from this tree is
`dist/desktop-installer-fullview/DocuRebuild-1.1.4-setup.exe` (201,237,512 bytes
/ 191.92 MiB, SHA-256
`02F2A62DDD2685270EBD58FD97C210D2E5C05D86FC2A976A99ECCBD7B0810596`); its
packaged `win-unpacked` build passed 12/12 smoke steps in 15 s. The smoke suite
does not exercise Full View itself. Included in 1.1.7.

**Smaller desktop payload.** The PyInstaller sidecar omits unused MuPDF
development headers and import libraries, and the Tesseract payload drops 20
unused Pango/Cairo/GLib/fontconfig DLLs while keeping `libexpat` and `libiconv`
for `libarchive`. A clean packaged build fell from 195.93 MB to 191.91 MB and the
installed footprint from 598.41 MB to 582.79 MB. The 12/12 desktop smoke suite
and the real-scan OCR benchmark were unchanged; the smaller installer is
included in 1.1.7.

**1.1.3 was built and smoke-tested but not published on its own; its changes
ship in 1.1.4.** Its installer is
`dist/desktop-installer/DocuRebuild-1.1.3-setup.exe` (205,444,142 bytes, 195.93
MB, SHA-256
`BCB80868CF88EE9A8581BB12CA84FB2B798CFC137E77D082640B62FD7D687E20`). It carries
the equation-extraction improvement and all post-v1.1.1 work; the published 1.1.1
asset is unchanged.

**1.1.3** is a maintenance build over 1.1.2. It starts equation review from
normalised LaTeX rebuilt from the stored OCR word boxes instead of raw OCR text,
and strengthens the optional AI equation prompt, with no schema migration. The
packaged `win-unpacked` build passed 12/12 `npm run smoke:desktop` steps in 17 s.

**1.1.2** was a maintenance build over 1.1.1. It added the read-only cross-page
region review, the `en-US`-only Chromium locale trimming, and the documented
optional-task evaluations (provider quota, macOS/Linux feasibility and the
PaddleOCR decision). No schema migration; upgrading keeps existing projects.

**1.1.1** was a maintenance release over 1.1.0. It added bounded PDF memory,
per-project import serialisation, a real-scan OCR baseline, an accessibility
audit, a large-document performance/cancellation drill and the automated
desktop E2E smoke suite (`npm run smoke:desktop`). It superseded
`DocuRebuild-1.1.0-setup.exe`.

**1.0.2** unified checkboxes, switches and radios across the workspace and fixed
the Edit Image dialog reloading, resetting its controls or flickering during
adjustments.

**1.0.1** fixed image/thumbnail/figure loading in the installed build and added
the factory reset, dashboard multi-select bulk delete and a guard that refuses
to delete a project folder outside the data folder.

## Completed — 1.x MUST HAVE

| Area | Delivered |
| --- | --- |
| Foundation | npm-workspaces monorepo, React/Vite/Tailwind client, FastAPI backend, SQLite + Alembic, shared contracts, design tokens, typed errors |
| Projects and storage | Local app/project databases, project folders, manifest, create/open/rename/delete-to-trash, dashboard multi-select bulk delete, integrity checks |
| Import | Images (JPG/PNG/WebP/BMP/TIFF) and PDFs, immutable originals, EXIF, checksums, 150 DPI PDF rendering, background jobs with progress and cancellation, PDF text-layer extraction |
| Image processing | Non-destructive crop, perspective, deskew, grayscale, contrast, brightness, sharpness, denoise, threshold, shadow/background cleanup, before/after preview, reset |
| OCR | Bundled Tesseract 5.4 `eng`/`mya`/`osd`, page segmentation choice, confidence, editable/verifiable blocks, stale detection, layout hints and overlay, layout-aware paragraph/list/heading reconstruction on insert, local CER/WER benchmark |
| Tables | Editable tables, merge/split, word-box proposals, page-level row grouping, drawn-rule grids with merged cells, per-cell alignment and correction, local/AI reading of a saved crop |
| Figures and equations | Manual crops, local text extraction, PDF/raster region proposals, inline images, captions, numbering, cross-references, LaTeX equations with KaTeX, Word OMML, optional vision transcription |
| Editor and export | Tiptap editor with links, find/replace, tables, figures, equations, footnotes and headers/footers; typography and scientific formatting: font family selection with Windows font detection and custom font import, superscript/subscript, text justification; Markdown, TXT, DOCX and PDF export with configurable page/margin, embedded fonts |
| History and backup | Document revisions with compare/restore, activity log with CSV/JSON export, verified zip and password-encrypted `.drbz` backup, additive and selective restore, local vault with retention, opt-in scheduled copies |
| AI (BYOK) | Local Ollama, custom OpenAI-compatible and 12 cloud adapters, dynamic discovery, encrypted key vault, rotation/failover, per-task routes, limits and budget, remote consent, metadata-only usage ledger, reviewable proposals |
| Desktop release | Electron shell, PyInstaller sidecar, loopback-only token-protected API (including API subresource requests), strict CSP and sandbox, bundled OCR, per-user NSIS installer, data-preserving uninstall, AGPL licensing and third-party notices |
| Data management | Typed-confirmation factory reset that removes only app-owned data and keeps the application installed |
| Internationalization | English and Burmese, live switching, key-parity tests, Unicode-safe layout |
| Interface polish | Shared themed checkbox/switch/radio controls; Edit Image and the source viewer update previews in place without remounting, flickering or losing dialog state |

## Completed after 1.1.0

**Opaque PDF drawing extraction (28 November 2026).** A PDF page that exposes no
usable embedded image and no vector drawing is now analysed from its rendered
page, so artwork stored as opaque page/form content (for example a scanned page)
can produce a low-confidence figure proposal instead of nothing. Raster analysis
runs only when exact PDF geometry is absent, which avoids offering the same figure
twice and keeps the cost off vector-rich pages. The proposal keeps the page's
display-pixel geometry and the existing crop path uses source pixels without
upscaling; nothing is saved automatically, so review and manual selection remain
the fallback. Rotated or edited PDF pages use the same rendered-page path. The
limitation is explicit: a mixed page with one exact figure and one opaque drawing
may propose only the exact figure, and light or very small drawings can be missed.
Backend 450 tests and web 364 tests pass.

**Nested table separation (28 November 2026).** A table drawn wholly inside one
cell of a larger drawn table is now offered as a separate proposal linked to its
parent cell, instead of being flattened into the parent or duplicated. The
page-wide table endpoint returns a stable candidate key, the child's parent key
and 1-based cell, and the parent's nested count; the child's words are removed
from the parent cell so the two proposals never repeat content. The review dialog
badges both sides, explains the relationship, and writes the parent/cell into the
inserted source note. True nested editor tables are not supported by Tiptap, so
the child is inserted as a separate table with a clear note, which is the
non-destructive fallback the task allowed. Detection is limited to closed
drawn-rule grids; OCR word-box nesting without drawn rules remains a manual crop.
DOCX and PDF exports keep both grids and the parent structure. Backend 448 tests
and web 364 tests pass.

**Page-wide equation proposals (28 November 2026).** Equation blocks from the
latest OCR layout are now listed for a page through
`GET /projects/{id}/pages/{page_id}/equation-proposals`, ordered top-to-bottom and
left-to-right with source coordinates, block ids, confidence and the OCR text as a
LaTeX starting point. Only blocks the layout classifier labelled `equation` are
proposed, so tables and paragraphs are never offered, and inline math inside a
paragraph is not guessed at. A new **Detect equations** dialog lists the
candidates; reviewing one saves its crop and opens the existing equation dialog,
where the KaTeX preview must pass before anything is inserted. Transcription stays
optional and user-confirmed. Backend 444 tests and web 361 tests pass.

**Equation LaTeX normalisation (28 November 2026).** Each equation proposal now
carries a `latex` starting point alongside the raw OCR `text`, so the **Detect
equations** review opens on LaTeX that renders instead of raw OCR glyphs. It is
rebuilt deterministically from the stored OCR word boxes when they exist —
clearly smaller words become `^{...}`/`_{...}` — and Unicode math glyphs are
mapped to their commands (`θ` → `\theta`, `²` → `^2`, `cos` → `\cos`, `×` →
`\times`, `≤` → `\leq`), with `%`, `#`, `&` and `$` escaped. Nothing is guessed:
a misread character stays as read, the raw text remains in the candidate list,
and the KaTeX preview still gates insertion. Blocks without usable word boxes
fall back to the same normalisation of their text. The optional AI equation
prompt now also asks for fractions, scripts, brackets and pre-equals terms to be
preserved. Backend 468 tests and web 60 files / 369 tests pass.

**Page-wide figure detection evaluation (28 November 2026).** The figure
proposal pipeline is now scored against hand-labelled boxes with IoU matching
across ten representative layouts (embedded image, vector chart, captioned image,
shaded backing, background, logo, multi-column, two figures, raster chart,
text-only raster). Measured precision 1.00 and recall 1.00 (TP=8, FP=0, FN=0) on
the controlled corpus. The evaluation exposed and fixed a duplicate-proposal
defect: a short caption under a wide image produced two boxes; the caption band
now merges with the artwork when the two share most of the smaller box on both
axes. Method, results and limitations are in `docs/figure-detection.md`; the
resumable record is `docs/archive/task-history/should-have.md`.

**Practical-file validation (27 November 2026).** A lightweight normal-workflow
check imported 8 PDF pages and 5 supplied JPG scans. Source rendering,
PDF text extraction, Burmese and mixed-script OCR proposals, editing,
autosave/reopen, and plain-text export were exercised. The supplied PDF text
was usable, the Burmese schedule retained recognizable table structure with
manual date/number review, and handwriting/mixed-script areas remained
low-confidence OCR. No reproducible code defect or source-file change was
found. The brief record is in `docs/archive/PROGRESS-2026-11.md`.

**Large-document performance and cancellation (27 November 2026).** The
installed-equivalent Electron shell and packaged Python sidecar were profiled on
the N100/16 GB reference machine with raster PDFs from 1 to 400 pages, a
145k-character editor document, three repeated cancellations, concurrent import
jobs, a hard kill mid-import and shutdowns during OCR. Imports stayed linear at
0.259-0.267 s/page (400 pages in 106.7 s, peak 197 MB); ten repeated imports kept
the sidecar between 156.5 and 158.8 MB; the editor took 4.70 s for 144,753 typed
characters, autosaved 0.99 s after the last input and reopened in 0.57 s;
cancellation reached `cancelled` in 0.14-0.27 s with no temp files; and a crash
recovered 3 committed pages as `import_interrupted` before a clean import. Two
defects were found and fixed: PyMuPDF native stores accumulated ~19 MB per import
(now released after every PDF close/export) and concurrent imports in one
project collided on `page_number` (imports are now serialised per project). Full
evidence, limitations and reproduction commands are in `docs/performance.md`.

**OCR cancellation and stale-run recovery (28 November 2026).** The reliability

gap recorded by the performance drill is closed. A queued or running page run
can be cancelled from the OCR dialog (the button sits in the running panel) or
with `POST /api/projects/{id}/ocr/runs/{run_id}/cancel`: the run moves to
`cancelling`, the pooled worker terminates the local Tesseract process instead
of waiting for it, partial output is discarded, and the row ends as `cancelled`
with an `ocr_cancelled` activity event. A finished run is refused with
`ocr_not_running`. Independently, any run left `queued`/`running`/`cancelling`
by a crash, a hard kill or a quit is recovered on the next read (including from
the region and equation proposal endpoints) as `failed` with
`ocr_interrupted`, or as `cancelled` when the user had already asked to stop.
Graceful shutdown records active runs as interrupted, and only a `running` row
can become `succeeded`, so a late result cannot overwrite a finished run. The
proposal payloads gained an `ocr_cancelled` status with English and Burmese
copy. Verified with 475 backend tests (7 new: cooperative cancel, cancel
without a worker, cancel refused after completion, interrupted-run recovery,
stale-cancelling recovery, shutdown interruption and engine-process
termination), 369 web tests, typecheck, lint and a production build. A clean
`npm run desktop:dist` produced a separate 1.1.4 installer
(`DocuRebuild-1.1.4-setup.exe`, 205,449,910 bytes, SHA-256
`38F29388...58DD6`), and `npm run smoke:desktop` passed 12/12 steps in 15 s on
that packaged build. The change and build are pushed to `main`; no release was
published.

**Real-scan OCR validation (27 November 2026).** A three-page public-domain
corpus with transcripts typed from the page now lives in
`backend/tests/fixtures/ocr-real/`, and `docs/ocr-benchmark.md` publishes the
measured CER/WER next to the synthetic baseline.

| Case | Content | Mode 3 CER / WER | Mode 11 CER / WER |
| --- | --- | --- | --- |
| `english-prose` | 1905 letterpress novel page | 0.47% / 3.64% | 0.47% / 3.64% |
| `english-table` | 1975 US statistical table, 21 data rows | 50.78% / 96.40% | 22.43% / 92.54% |
| `burmese-mixed` | 1898 English/Burmese/transliteration page | 45.33% / 97.78% | 36.77% / 76.30% |
| **Overall** | 4,293 reference characters | **42.00% / 80.60%** | **22.64% / 73.66%** |

Reproduce from `backend/` with
`python -m app.ocr_benchmark tests/fixtures/ocr-real` and add
`--segmentation-mode 11` for the sparse-text run. Provenance, SHA-256 values,
crop boxes and transcription conventions are in
`backend/tests/fixtures/ocr-real/ACQUISITION.md`.

Recorded limits: one transcriber and no second proofreader (Burmese tone marks
are the least certain part of the reference); no scored Burmese-only case,
because the one suitable page has no trustworthy transcript and is kept in
`blocked/` as a qualitative observation; and no DPI metadata on any image,
because the adapter re-encodes without a resolution hint. The table and mixed
numbers are dominated by reconstruction (thousands separators, column leaders,
Burmese dot leaders), not by character recognition, so they describe the current
adapter rather than the engine's ceiling.

**Installed-app accessibility audit (27 November 2026).** Documented test matrix
for the desktop journey, with contrast automation, component keyboard/focus
tests, a skip link/main landmark, a labelled editor toolbar and dialog
Escape/restoration checks. The installed executable launched on Windows NT
10.0.26300.0. NVDA and Narrator were unavailable in this environment, so the
interactive screen-reader pass is recorded as a blocked, not-certified item; see
`docs/archive/PROGRESS-2026-11.md` and
`docs/archive/PROJECT_COMPLETION_REPORT.md` section 13.9.

**Automated desktop E2E smoke suite (28 November 2026).** `npm run smoke:desktop`
runs a deterministic, disposable-profile smoke suite against the packaged
`win-unpacked` build: launch/sidecar → create project → import PDF → render
source pages → OCR/review/insert → edit/save/reopen → export
(Markdown/TXT/DOCX/PDF) → backup/restore → clean shutdown with sidecar stop
verification. It writes a JSON report (`docs/smoke/desktop-smoke.json`, ignored),
and the shutdown step tolerates the expected DevTools connection-close race.

**Quick-win regression audit (28 November 2026).** The seven earlier requests
(source rendering after restart, dialog stability, checkbox/switch semantics,
factory reset, bulk delete, OCR paragraph reconstruction and typography) were
audited against the current tree and the packaged `win-unpacked` build. All
seven are VERIFIED WORKING, so no defect was fixed and no application/test/locale
code changed, per the prompt. Evidence: 450 backend tests, 59 web files /
364 web tests, focused re-runs of 120 backend and 69 web tests, the packaged
1.1.1 smoke report, and a disposable DOCX/PDF justification probe. Full audit
matrix and limitations: `docs/archive/task-history/quick-wins.md`.

**Persisted region proposals evaluation (28 November 2026).** The optional task
to persist OCR-derived region proposals for cross-page batch review was
evaluated rather than implemented. Current proposals are derived on demand from
the latest successful OCR run plus the current source asset and rotation, and are
never stored, which makes stale geometry structurally impossible. The record
documents that trade-off, a stable identity/versioning design (`ocr_run_id` +
`source_asset_id` + `rotation` + page revision) that any future persistence must
enforce, and the decision: keep proposals derived and non-persisted because a
proposal table would duplicate state already captured by accepted `elements` and
reintroduce a second source of truth for a navigation-only benefit. The owner
approved the read-only cross-page aggregation, which is implemented below. Two
regression tests now lock the stale/regeneration invariants. Full design and
decision: `docs/archive/task-history/optional-future.md`.

**Read-only cross-page region review (28 November 2026).** A new **Review
regions across pages** action lists each page's derived figure, table and
equation suggestions in one overview. `GET /projects/{id}/region-proposals`
aggregates the existing per-page `propose_regions()` result, so the same
`ocr_run_id`, source-asset and rotation staleness rules apply and no proposal is
persisted. The scan is bounded to 100 pages per request (200 maximum) and
returns `truncated`/`next_page_number` for resuming. Selecting a suggestion
navigates to the page and opens the normal element review dialog; there is no
batch accept and nothing is saved without confirmation. Tests cover page order,
skipped/stale pages, the bounded scan, the dialog hand-off, the empty state and
the truncated note. Backend 456 tests and web 60 files / 368 tests pass.

**Installer footprint reduction (28 November 2026).** The electron-builder config
now keeps only the `en-US` Chromium locale (`electronLanguages` in
`apps/desktop/package.json`); the application's English/Burmese UI and the
`eng`/`mya`/`osd` OCR data are unaffected because they come from the web bundle
and bundled Tesseract. A full `npm run desktop:dist` rebuild and the 12/12
`npm run smoke:desktop` suite verified the trimmed build. Measured: installer
204.19 -> 195.92 MB, installed 646.64 -> 598.39 MB, Chromium locales 55 files
(48.82 MB) -> 1 file (0.56 MB). The installer shrinks less than the installed
footprint because the dropped locale files compress well in the NSIS payload.
This trimmed build now ships in the locally verified 1.1.2 and 1.1.3 installers
and the locally verified 1.1.4 build; the published v1.1.1 asset is unchanged. Full evidence:
`docs/archive/task-history/optional-future.md`.

**PaddleOCR adapter evaluation (28 November 2026).** With the owner's approval,
PaddleOCR 3.7.0 / PaddlePaddle 3.3.1 were installed in a throwaway environment
and scored on the same real-scan corpus with the repository's own CER/WER
scorer. PaddleOCR has no Burmese model, so the mixed page had to be read with the
English recogniser and its Burmese column came out as garbage. The best overall
configuration, PP-OCRv4 mobile, cut table CER from 22.43% to 8.33% but regressed
prose from 0.47% to 5.18% and mixed from 36.77% to 43.41%; PP-OCRv5 mobile only
matched Tesseract on prose. Runtime was 137-162 s versus 10.31 s for Tesseract,
peak memory 593-618 MiB, and the runtime packages are about 842 MB against the
current 108.61 MB sidecar. The default oneDNN path also crashed on this Windows
CPU and needed `enable_mkldnn=False`. **Decision: do not implement the adapter;
keep Tesseract as the default.** Full method, numbers and limitations:
`docs/archive/task-history/optional-future.md`.

## Completed prompt-pack tasks (MUST HAVE and SHOULD HAVE)

All eight tasks in `01_MUST_HAVE` and `02_SHOULD_HAVE` of the remaining-work
prompt pack are complete. Each task has a detailed evidence section in
`docs/archive/PROJECT_COMPLETION_REPORT.md` §§13-16 and
`docs/archive/task-history/should-have.md`.

| Series | Tasks | Evidence | Commits |
| --- | --- | --- | --- |
| 01 MUST HAVE | Real-scan OCR baseline, accessibility audit, large-document performance/cancellation, desktop E2E smoke suite | `docs/ocr-benchmark.md`, `docs/performance.md`, `npm run smoke:desktop`, archived report §§13-15 | `8cb208c`, `09b5f99`, `ad7809d` |
| 02 SHOULD HAVE | Page-wide figure detection, page-wide equation proposals, nested table separation, opaque PDF drawing extraction | `docs/figure-detection.md`, `docs/archive/task-history/should-have.md`, archived report §16 | `04f0b5f`, `0708826`, `25ffbc7`, `0d2aa0e` |

Current tree verification: 520 backend tests, 76 web files / 455 tests,
typecheck, lint and production build clean. These commits are on `main` after
the v1.1.1 release tag. The locally verified 1.1.2 and 1.1.3 installers carry
the post-v1.1.1 work (1.1.3 adds the equation-extraction normalisation); the
locally verified 1.1.4 build adds OCR cancellation and stale-run recovery. The
1.1.7 tree adds Word-like editor colours, the floating translator with a
183-language picker, the floating text reconstruction panel with local cache and
history, simpler AI task routing, the blur slider, the AI Assistant panel, Full
View and the smaller payload. The 1.1.8 tree adds optional source-page
verification and the persistent source-page-list toggle; it is built and
smoke-tested, with no GitHub release asset published.

## Known gaps for a wider (non-Windows) production release

These are quality/reach gaps, not missing 1.x features. They are deliberately
**not** implemented in this release. The originally listed MUST HAVE items are
all addressed; the residual gaps below and the optional prompt-pack work are
what remain.

1. **Accessibility certification (audit done; screen-reader pass blocked).**
   The 27 November 2026 audit delivered the test matrix, contrast automation,
   component keyboard/focus tests, a skip link/main landmark, a labelled editor
   toolbar and dialog Escape/restoration checks. The remaining item is an
   interactive NVDA/Narrator pass on the installed application, which was not
   possible here because neither screen reader was available. This is not
   claimed as WCAG certification.
2. **Desktop end-to-end automation.** ✅ Completed 2026-11-28. A repeatable
   one-command smoke suite (`npm run smoke:desktop`) exercises launch/sidecar,
   create project, import PDF, render source pages, OCR/review/insert,
   edit/save/reopen, export (Markdown/TXT/DOCX/PDF), backup/restore and clean
   shutdown with sidecar stop verification. Uses disposable data directories
   and deterministic CDP-driven steps. Report at `docs/smoke/desktop-smoke.json`.
3. **OCR cancellation and crash recovery.** ✅ Completed 2026-11-28. A queued or
   running page run can be cancelled from the OCR dialog and the API; the local
   Tesseract process is terminated, partial output is discarded, and the run is
   recorded as `cancelled`. Runs left active by a crash, hard kill or quit
   recover as `ocr_interrupted` (queued/running) or `cancelled` (cancelling),
   including from the proposal endpoints. A hard kill during import can still
   leave one unreferenced processed image from the in-flight page.
4. **Code signing.** A certificate and signed installer/release process.
5. **macOS/Linux packaging** if those platforms become supported.

## Deferred — SHOULD HAVE

- Automatic table detection beyond the delivered row-block, drawn-rule,
  nested-drawn-grid, crop and AI-crop paths (all now implemented for review);
  text-only merged-cell inference is still manual.
- A bundled offline LaTeX typesetter for PDF export (equations currently export
  as LaTeX source).
- Remaining OMML edge cases (colour, accent semantics).
- Provider-specific AI parameters beyond temperature/timeout, and proactive
  quota prediction.
- A slimmer Tesseract build (the Chromium locale trimming is now applied; the
  bundled Tesseract runtime is still 178.10 MB).
- Automatic update checking and delta updates.
- Additional OCR engines behind the existing adapter, only if they preserve the
  review/verification guarantees.

## Deferred — OPTIONAL

- Additional interface languages.
- PaddleOCR or other heavier local engines.
- More export templates and page-layout reconstruction from source geometry.
- Team/shared-project workflows (would require a separate local/self-hosted
  design; no cloud account is planned).
- Plugins or scripting for custom reconstruction rules.

## Prompt-pack work (complete)

The quick-win audit is complete and all five optional tasks are evaluated or
applied. No prompt-pack task is pending. If a new task is approved, run one per
session and follow the paste-ready instructions in
[`CONTINUE_PROMPT.md`](CONTINUE_PROMPT.md); record
evidence in `docs/archive/task-history/should-have.md`, `docs/archive/task-history/quick-wins.md`,
`docs/archive/task-history/optional-future.md` or a new series-specific progress file.

| Order | Task | Next action |
| --- | --- | --- |
| 1 | `04_QUICK_WINS_AND_REGRESSION_CHECKS/01_Audit_Previously_Requested_Fixes.md` | done — all seven VERIFIED WORKING; no confirmed defect, no code change; `docs/archive/task-history/quick-wins.md` |
| 2 | `03_OPTIONAL_FUTURE/01_Persisted_Region_Proposals_Batch_Review.md` | done — evaluation kept proposals derived and non-persisted; the approved read-only cross-page aggregation is implemented (bounded, resumable, no batch accept) with 4 backend + 4 web tests; `docs/archive/task-history/optional-future.md` |
| 3 | `03_OPTIONAL_FUTURE/02_PaddleOCR_Adapter_Evaluation.md` | done — evaluated on the real-scan corpus; no Burmese model, mixed accuracy, ~8x sidecar footprint and 13–16x slower pages; decision not to implement; `docs/archive/task-history/optional-future.md` |
| 4 | `03_OPTIONAL_FUTURE/03_Provider_Quota_Introspection.md` | evaluated — capability matrix delivered; report-only, no provider calls; only OpenAI/Anthropic (admin keys), OpenRouter and DeepSeek have verified official endpoints; `docs/archive/task-history/optional-future.md` |
| 5 | `03_OPTIONAL_FUTURE/04_Windows_Installer_Footprint_Optimisation.md` | done — `electronLanguages: ["en-US"]` applied; verified `desktop:dist` + 12/12 smoke; installer 204.19 -> 195.92 MB, installed 646.64 -> 598.39 MB; carried into 1.1.2; `docs/archive/task-history/optional-future.md` |
| 6 | `03_OPTIONAL_FUTURE/05_macOS_Linux_Feasibility.md` | evaluated — platform matrix, blockers and effort estimate; report only, no implementation; `docs/archive/task-history/optional-future.md` |

## Explicitly out of scope for 1.x

- Mobile application, PWA install, camera import and device pairing.
- Cloud accounts, mandatory cloud storage or telemetry.
- Automatic Zawgyi/Unicode conversion.
- Silent or automatic paid AI usage.

## Known limitations

See `PROJECT_MEMORY.md` §12 and `CHANGELOG.md` §1.1.0. The headline limits are:
Windows x64 only, ~196 MB installer / ~598 MB installed in the 1.1.4 build
(the published 1.1.1 asset is ~204 MB / ~650 MB), a three-page real-scan
OCR corpus (not a population estimate, one transcriber, no scored Burmese-only
case), page-wide equation proposals depend on OCR equation blocks, nested tables
are inserted as separate linked tables because the editor has no nested-table
node, opaque PDF artwork is proposed from the rendered page at low confidence and
may still need manual selection, no code signing, no
interactive screen-reader certification, one accepted low-severity KaTeX
advisory, and a hard kill can still leave one OCR preparation PNG in the data
folder's `tmp/` (the run itself now recovers as `ocr_interrupted`). Performance and memory
were measured to 400 pages on one N100/16 GB machine (`docs/performance.md`); a
1,000-page import, low-memory hardware and low-power/thermal variations remain
unmeasured. An automated desktop E2E smoke suite is now available
(`npm run smoke:desktop`, section "Completed after 1.1.0"). Current prompt-pack
status and the one-task-per-session handover are in
[`CONTINUE_PROMPT.md`](CONTINUE_PROMPT.md).
