# ADR-002: Phase 2 Security Hardening Sign-Off & Multi-Tenant AuthN/AuthZ Roadmap

- **Status**: Accepted
- **Date**: 2026-12-10
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md)
- **Implements**: [Phase-2-Security-Hardening-Spec.md](../01-Product/Phase-2-Security-Hardening-Spec.md)
- **Applies To**: `bundle.js`, `index.html`, `styles.css`, and future BFF / mobile clients

---

## 1. Context & Architectural Sign-Off

Phase 1 dry-run security audits ([Phase-1-Agent-Setup-Log.md](../03-Engineering-Logs/Phase-1-Agent-Setup-Log.md)) identified P0/P1 blockers across student PII exposure, fail-open EXIF image handling, DOM XSS sinks, cross-profile state leaks, API key transport, and unpinned CDN/CSP configuration.

This ADR grants **System Architect sign-off** on the Phase 2 hardening architecture for `bundle.js` and `index.html` and establishes the multi-tenant AuthN/AuthZ roadmap (WebApp first, Android/iOS app stores later) so Phase 2 storage schemas migrate cleanly without breaking changes.

---

## 2. Phase 2 Architectural Contracts (Actionable for Builders #03, #04, #05)

### 2.1 Opaque Profile IDs, Local Nicknames & Legacy Migration (`Builder #05`, `#03`, `#04`)

1. **Zero Hardcoded Minor PII**:
   - Replace hardcoded minor names across `index.html` (`<meta name="description">`, `<footer>`), `bundle.js` (`STUDENTS`, `INITIAL_UNITS`, `BIOLOGICAL_DIAGRAMS`, `dialogue`, `dadJokes`, `simulateMultiPageAnalysis`, `buildSmartStudyUnit`, `analyzeWorksheetPacket`, `shareResultToDad`, `resetDefaults`), and URL query params (`?student=`).
   - Canonical opaque profile IDs and generic default labels:
     - `student_es` — Grade band: `Elementary School`, default fallback label: `Elementary Explorer`
     - `student_ms` — Grade band: `Middle School`, default fallback label: `Middle School Champ`
   - In `BIOLOGICAL_DIAGRAMS`, replace `msDadTip` / `esDadTip` with `tips: { student_ms: "...", student_es: "..." }`.

2. **Local-Only Display Nicknames (`dadwork_profile_names`)**:
   - Store optional parent-customized nicknames strictly in browser `localStorage` under `dadwork_profile_names`:
     ```json
     { "student_es": "Explorer", "student_ms": "Champ" }
     ```
   - Rules: trim whitespace, enforce max length (24 chars), fallback to generic profile label if empty, and pass through `escapeHtml()` on every render.
   - **Isolation boundary**: Never transmit `dadwork_profile_names` to Gemini, never embed nicknames in `?student=` or `#unit_data=` share links, and omit them from default unit backups.
   - Expose nickname editing in Settings (`renderSettingsView()`) so families can personalize locally without PII entering public source files.

3. **Backward-Compatible `localStorage` & URL Migration (`migrateLegacyProfiles()`)**:
   - Execute a deterministic idempotent migration inside `DadWorkApp` constructor **before** `loadUnits()`:
     - `LEGACY_STUDENT_ID_MAP = { student_ms: 'student_ms', student_es: 'student_es' }`
     - `LEGACY_UNIT_ID_MAP`:
       - `unit_student_es_science_1` -> `unit_es_science_1`
       - `unit_student_ms_biology_1` -> `unit_ms_biology_1`
       - `unit_student_es_math_1` -> `unit_es_math_1`
       - `unit_student_ms_math_1` -> `unit_ms_math_1`
     - Remap `dadwork_selected_student` via `LEGACY_STUDENT_ID_MAP` (default `'student_es'`).
     - Remap every stored unit in `dadwork_study_units_v1`: rewrite `unit.studentId` via `normalizeStudentId()`, remap legacy initial unit IDs via `LEGACY_UNIT_ID_MAP` while **preserving existing `attempts`**, strip legacy un-sanitized raw `.docx`/video binaries from `sourcePages`, and persist migrated units back once.
     - Normalize incoming `?student=`, `?unit=`, and `#unit_data=` URL parameters through the same `LEGACY_STUDENT_ID_MAP` / `LEGACY_UNIT_ID_MAP` helpers so previously copied share links continue working.

### 2.2 Fail-Closed EXIF Stripping, Upload Allowlist & Gemini Transport (`Builder #04`)

1. **Fail-Closed `compressImageFile()`**:
   - Reject (`Promise.reject(new Error(...))`) on both `img.onerror` and `reader.onerror`; remove the `img.onerror => resolve(e.target.result)` fallback (`bundle.js:1060`).
   - Remove the raw `FileReader` fallback in `addFilesToPacket()` `catch` (`bundle.js:3904-3906`). If an image (including HEIC without browser decoder support) cannot be decoded and re-encoded via `<canvas>`, reject the file and display a clear, escaped UI notice.
2. **Strict MIME/Extension Allowlist in `addFilesToPacket()`**:
   - Replace the permissive `else` fallback (`bundle.js:3907-3912`) with an explicit allowlist:
     - **Images**: `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `.heic` (must succeed through `compressImageFile`). **Explicitly reject** `image/svg+xml` and `.svg`.
     - **Documents**: `.pdf` (`application/pdf`), `.docx` (`application/vnd.openxmlformats-officedocument.wordprocessingml.document`), plain text `.txt`/`.md`/`.csv` (`text/plain`, `text/markdown`, `text/csv`). **Explicitly reject** `.html`, `.htm`, `.xhtml`, `.xml`, `.js`, executables, and unknown binaries.
     - **Video (if kept)**: `video/mp4`, `video/webm`, `video/quicktime` only, strictly bounded in size for transient AI packet analysis.
3. **Storage Minimization (`sourcePages`)**:
   - Never persist raw `.docx`, `.doc`, `.txt`, or video `data:` binary payloads inside `localStorage` (`unit.sourcePages` / `unit.sourcePhotoUrl`). Keep only file metadata (`name`, `mimeType`, `sizeFormatted`, type flags, bounded `textPreview`) plus canvas-reencoded JPEG thumbnails (`data:image/jpeg;base64,...`). For PDFs, retain extracted text preview/metadata rather than multi-megabyte raw `data:application/pdf` blobs in `localStorage`.
4. **Gemini API Key Transport & Prompt Minimization**:
   - Move the API key out of `?key=...` URLs (`bundle.js:1071, 1147`) into the HTTP header `'x-goog-api-key': key.trim()` in both `testGeminiApiKey()` and `analyzeWorksheetPacket()`.
   - Stop interpolating `currentKey` into `innerHTML` `value="..."` attributes (`bundle.js:4233, 4340`); assign `input.value` via DOM property after mounting or keep input blank with a non-secret status pill.
   - Strip local filenames (`p.name`) from Gemini prompt `parts`, use only opaque profile IDs + age bands (`student_es` = Elementary School, `student_ms` = Middle School), instruct Gemini never to include or echo student PII in JSON output, and validate/normalize returned `studentId` with fallback to `preferredStudentId`.

### 2.3 Strict `studentId` Profile Isolation & Safe Share/Export (`Builder #05`)

1. **`getActiveUnit()`**: Enforce `u.id === this.activeUnitId && u.studentId === this.currentStudentId`.
2. **`switchStudent(studentId)`**:
   - Normalize `studentId`; return early if invalid.
   - If `this.activeQuizRunner` is active, call `this.activeQuizRunner.stopTimer()` and clear `this.activeQuizRunner = null`.
   - Clear `this.activeUnitId = null`, `window._pendingNewUnit = null`, `this.packetPages = []`, and reset `this.selectedSubjectFilter = 'ALL'`.
   - If `this.currentView` is unit-scoped (`'study'`, `'quiz'`, `'progression'`), reset `this.currentView = 'dashboard'`.
3. **`copyUnitShareLink(unitId)` & `#unit_data=` Import**:
   - Scope unit lookup to `this.currentStudentId`.
   - For custom units, strip `sourcePages`, `sourcePhotoUrl`, **and `attempts`** before serializing `#unit_data=`.
   - For preloaded units, use opaque `?unit=${encodeURIComponent(unit.id)}&student=${encodeURIComponent(unit.studentId)}`.
   - On `#unit_data=` import in `checkForSharedUrlUnit()`, enforce a decoded payload size cap (e.g., 128 KB), pass through `sanitizeUnitObject()`, and force `attempts = []`.
4. **`exportData()`**:
   - Export only `this.getStudentUnits(this.currentStudentId)` (active profile only), strip `sourcePages`/`sourcePhotoUrl` raw media blobs by default, and exclude `dadwork_gemini_api_key` and `dadwork_profile_names`. Use `Blob` + `URL.createObjectURL` (revoked after download).

### 2.4 Centralized XSS Sanitization & Delegated Event Architecture (`Builder #03`)

1. **Sanitization Helpers (Top of `bundle.js`)**:
   - `escapeHtml(val)`: Coerce nullish to `''`, string-cast, and escape `&`, `<`, `>`, `"`, `'`, `` ` ``. Wrap **all** untrusted interpolations (filenames, AI JSON fields, API errors, `window` error message, user inputs, `dadwork_profile_names`).
   - `sanitizeImageSrc(uri)`: Allow only `^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$` or safe relative local paths; block `image/svg+xml`, `data:text/html`, and `javascript:`.
   - `sanitizeDownloadUri(uri)`: Allow only validated safe MIME `data:` URIs (`application/pdf`, `image/jpeg|png|webp|gif`, `video/mp4|webm|quicktime`) or `blob:`/`https:` URLs.
   - `sanitizeUnitObject(raw)`: Deep-validate and normalize unit schema (`id`, `studentId`, `subject`, `diagramType`, `title`, `notes`, `studyGuide`, `memorizationItems`, `quizQuestions`, `attempts`), coercing field types and stripping unexpected properties or raw binary non-image attachments.
2. **Delegated `data-*` Listeners (Zero Inline Handlers)**:
   - Remove all inline `onclick="..."`, `onchange="..."`, `oninput="..."` attributes across `bundle.js` (including the global error handler reset button, `renderPinBadge` SVG pins, quiz controls, study tabs, modals, and upload inputs).
   - Register single delegated `click` and `change` listeners on persistent containers (`document` / `#app-header` / `#app-main` / modal root) dispatching via `data-action` + escaped `data-*` attributes. For `speakWord`, look up `wordToSpell` from the active in-memory question by index instead of interpolating text into JS handlers.
   - Replace `window.open('${p.data || src}')` (`bundle.js:2584`) with an in-app safe image modal (`sanitizeImageSrc()`) or a `Blob` viewer opened with `window.open(blobUrl, '_blank', 'noopener,noreferrer')`; enforce `rel="noopener noreferrer"` on all blank-target links.

### 2.5 `index.html` Supply-Chain, Referrer & CSP Hardening (`Builder #03`)

1. **Metadata & SRI**:
   - Add `<meta name="referrer" content="no-referrer">` in `<head>`.
   - Add `integrity="sha384-..."` and `crossorigin="anonymous"` to all three pinned CDN scripts (`canvas-confetti@1.6.0`, `mammoth@1.6.0`, `pdf.js@3.11.174`). Builder #03 must compute and verify the exact SHA-384 hashes directly from the pinned CDN responses before committing.
   - Keep `pdf.worker.min.js` pinned to `3.11.174` on `cdnjs.cloudflare.com`.
2. **CSP Strategy (Transitional Phase 2 vs. Static Tailwind Next Step)**:
   - Currently `https://cdn.tailwindcss.com` runs client-side JIT styling (injecting `<style>` tags) and `index.html:12-24` contains an inline `tailwind.config` `<script>`. Additionally, `styles.css:3` imports Google Fonts (`fonts.googleapis.com`).
   - **Phase 2 Immediate Step**: Extract `index.html:12-24` into a small local file `tailwind-config.js` (loaded via `<script src="tailwind-config.js">`) so `<meta http-equiv="Content-Security-Policy">` can enforce `script-src` **without `'unsafe-inline'`**:
     ```text
     default-src 'self';
     script-src 'self' https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://cdnjs.cloudflare.com;
     style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
     font-src 'self' https://fonts.gstatic.com;
     img-src 'self' data: blob:;
     media-src 'self' data: blob:;
     connect-src 'self' https://generativelanguage.googleapis.com;
     worker-src 'self' blob: https://cdnjs.cloudflare.com;
     object-src 'none';
     base-uri 'self';
     form-action 'self';
     ```
   - **Next Architectural Step (Pre-Public Launch)**: Replace `cdn.tailwindcss.com` with a build-time static Tailwind CSS output, self-host vendor JS/fonts, and replace inline `style="..."` progress widths in `bundle.js` with classes/DOM property updates. This removes `'unsafe-inline'` from `style-src` and removes third-party runtime script origins from `script-src`, while enabling HTTP-header `frame-ancestors 'none'` on the BFF.

---

## 3. Long-Term Architectural Roadmap: Multi-Tenant Parent & Student AuthN/AuthZ

Deployment progresses in three stages: **Stage 1 (Current Phase 2)** static household web app on GitHub Pages -> **Stage 2 (Public Web Launch)** multi-tenant WebApp with BFF + SaaS billing -> **Stage 3 (Mobile Stores)** Android (Play Store) & iOS (App Store) clients sharing the same BFF and claim model.

```mermaid
flowchart LR
  subgraph Client["Untrusted Client Tier"]
    P["Parent Surface (Web / Mobile)"]
    S["Student Surface (Study / Quiz Only)"]
  end

  subgraph Server["Trusted Backend-for-Frontend (BFF)"]
    Auth["AuthN / AuthZ Gate (familyId + role)"]
    Proxy["Gemini AI Proxy (KMS Key Custody)"]
    Ent["Entitlements & Webhook Verifier"]
    DB[("Tenant DB (RLS by familyId + studentId)")]
  end

  subgraph External["External Providers"]
    Gem["Google Gemini API"]
    PSP["Stripe SAQ-A / Play Billing / StoreKit 2"]
  end

  P -->|"Parent JWT / HttpOnly Cookie"| Auth
  S -->|"Student Device Token (role=student)"| Auth
  P -.->|"Hosted Checkout / Native IAP Only"| PSP
  PSP -->|"Signed Webhooks / Receipts"| Ent
  Auth --> Proxy
  Auth --> DB
  Ent --> DB
  Proxy -->|"Server-Owned API Key"| Gem
```

### 3.1 Separate Parent and Student Entry Points

| Dimension | `parent` Entry Point | `student` Entry Point |
|---|---|---|
| **Auth Mechanism** | Email + Passkey / OIDC (WebAuthn or Magic Link + MFA) | Kid-safe QR/pairing code -> short-lived device-bound token + optional 4–6 digit family PIN (no minor email/password) |
| **Capabilities** | Manage family profile, upload/edit packets, trigger AI generation, view all household students, share units, manage billing | View assigned units, study guides, flashcards, diagrams, scratchpad, and take quizzes for **own `studentId` only** |
| **Restricted Boundaries** | Full billing access via SAQ-A hosted fields / native IAP | **Hard blocked** from billing/checkout routes, AI key/config views, packet deletion, and sibling data |
| **Token Storage** | Web: `HttpOnly; Secure; SameSite=Lax` cookie; Mobile: Keystore/Keychain | Web: scoped student session cookie / device storage; Mobile: Keystore/Keychain (never holds parent refresh token) |

### 3.2 Mandatory BFF / API Proxy Before Public Launch

- **No Shared Client Keys**: Phase 2's client-side `dadwork_gemini_api_key` is strictly a single-household BYOK pattern. Before public multi-tenant launch, **never** bundle a shared Gemini API key into web JS or Android/iOS binaries, and **never** distribute a parent's raw Gemini key to student devices.
- **BFF Responsibilities**:
  1. Hold the production Gemini key solely in server KMS/Secret Manager and proxy generation requests via `/api/v1/units/analyze`.
  2. Verify `familyId`, `role`, and `allowedStudentIds` claims on every endpoint before DB reads/writes or AI calls.
  3. Enforce server-side entitlements verified exclusively through signed Stripe/PayPal webhooks (Web), Google Play Developer API (Android), and App Store Server Notifications v2 (iOS) — upholding `ADR-001` Section 2.4 (SAQ-A).
  4. Apply per-family rate limits, payload MIME/size re-validation, and PII-redacted structured logs (never logging student nicknames, uploaded homework images, or worksheet text).

### 3.3 Seamless Schema Evolution from Phase 2 to Multi-Tenant Claims

Phase 2's opaque `studentId` + `studentId`-scoped unit storage maps 1:1 into multi-tenant JWT/session claims without rewriting study/quiz domain logic:

| Layer | Phase 2 (Client-Only Baseline) | Stage 2–3 (Multi-Tenant Web + Mobile BFF) |
|---|---|---|
| **Identity Claim** | `this.currentStudentId` (`'student_es' \| 'student_ms'`) | Signed token claims: `{ sub, familyId, role: 'parent' \| 'student', allowedStudentIds: [...] }` |
| **Student Record** | Static age-band profile + local `dadwork_profile_names` | Server table `students (id, family_id, age_band, nickname_ciphertext)` where `id` uses opaque UUIDs / Phase 2 IDs (`student_es`, `student_ms`) during single-family import |
| **Unit Record** | `{ id, studentId, subject, ... }` in `dadwork_study_units_v1` | Server table `study_units` adding `family_id` + `student_id`; server AuthZ requires `unit.family_id === claims.familyId && claims.allowedStudentIds.includes(unit.student_id)` |
| **Offline Cache** | `dadwork_study_units_v1` (device-wide) | Partitioned cache keyed by `dadwork_cache_${familyId}_${studentId}`, cleared on sign-out or profile revocation |
| **Payment Boundary** | None (`N/A` in Phase 2) | Web: Stripe Checkout / Elements (SAQ-A); Android: Google Play Billing; iOS: StoreKit 2 — unified into server `family_entitlements` |

---

## 4. Immediate Execution Checklist & Gate

1. **Agent #03 (`frontend-ui-builder`)**:
   - Implement `escapeHtml()`, `sanitizeImageSrc()`, `sanitizeDownloadUri()`, `sanitizeUnitObject()` in `bundle.js`.
   - Migrate all inline `onclick`/`onchange` handlers to delegated `data-action` + `data-*` listeners; replace `window.open(...)` image preview; add `rel="noopener noreferrer"`.
   - Harden `index.html`: neutral copy, `<meta name="referrer" content="no-referrer">`, SHA-384 SRI + `crossorigin="anonymous"` on pinned CDNs, extract `tailwind-config.js`, and add Phase 2 CSP `<meta>` tag.
2. **Agent #04 (`ai-doc-pipeline-builder`)**:
   - Make `compressImageFile()` and `addFilesToPacket()` fail closed on undecodable images and unknown/unsafe extensions (block `.svg`, `.html`); stop persisting raw `.docx`/video/PDF binaries in `localStorage`.
   - Switch Gemini calls to `'x-goog-api-key'` header; stop interpolating API key into DOM `value="..."`; strip minor PII and `p.name` from prompts.
3. **Agent #05 (`state-quiz-builder`)**:
   - Implement `student_es` / `student_ms` canonical IDs, `dadwork_profile_names` local nickname storage + Settings editor, and `migrateLegacyProfiles()`.
   - Scope `getActiveUnit()`, `copyUnitShareLink()`, and `exportData()` strictly to `this.currentStudentId`; strip `attempts` from `#unit_data=` shares; stop quiz timers and exit unit views inside `switchStudent()`.
4. **Verification Gate**:
   - Sequential local Ollama QA (`codegemma:2b`, `qwen2.5:3b-64k`), followed by independent `PASS` verdicts from Agent #07 (`privacy-pii-auditor`), Agent #08 (`appsec-pci-auditor`), and `dadwork-release-gate` before push.
