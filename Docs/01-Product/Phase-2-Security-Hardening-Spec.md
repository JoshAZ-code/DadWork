# Phase 2 Specification — Security, PII & XSS Hardening Baseline

- **Status**: Completed (All Local QA & Security Audit Gates Passed)
- **Target Scope**: `bundle.js`, `index.html`, `tailwind-config.js`
- **Governing Policy**: `.agents/rules/security-pii.md`, `Docs/02-Architecture/ADR-001-Agent-and-Security-Baseline.md`, `Docs/02-Architecture/ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md`

---

## 1. Objectives

Harden DadWork App to achieve `PASS` verdicts from both **Agent #07 (Privacy & PII Security Auditor)** and **Agent #08 (AppSec & Payment Boundary Auditor)** before adding new user-facing features or any future monetization.

---

## 2. Prioritized Requirements

### P0 — Blocking Security & Privacy Fixes
1. **Fail-Closed EXIF Stripping & File Allowlisting (`ai-doc-pipeline-builder`)**
   - Remove raw `FileReader` fallbacks on `img.onerror` (`bundle.js:1060`) and `catch` (`bundle.js:3904-3906`). Reject undecodable images (including unsupported HEIC) with a clear user message.
   - Replace the `else` fallback in `addFilesToPacket` (`bundle.js:3907-3912`) with a strict MIME/extension allowlist (reject `.svg`, `.html`, and unknown binaries).
   - Stop storing raw `.docx`/video binaries in `localStorage` (`sourcePages`) once text/frames are extracted.
2. **Centralized `escapeHtml()` & URI Sanitizers (`frontend-ui-builder`)**
   - Add `escapeHtml()`, `sanitizeImageSrc()`, `sanitizeDownloadUri()`, and `sanitizeUnitObject()` helpers at the top of `bundle.js`.
   - Escape all untrusted interpolations (filenames, AI JSON fields, API errors, `#unit_data=` imports, and user inputs) across all views and modals.
3. **Eliminate Unsafe Inline `onclick` Handlers (`frontend-ui-builder`)**
   - Remove all dynamic `onclick="..."` string interpolations (`unit.id`, `q.wordToSpell`, `item.term`, `p.data`, `diagramType`, `att.attemptNumber`) and migrate to `data-*` attributes + delegated event listeners.
   - Replace `window.open('${p.data || src}')` (`bundle.js:2584`) with a safe in-app preview or `noopener,noreferrer` Blob viewer.
4. **Strict `studentId` Profile Isolation (`state-quiz-builder`)**
   - Scope `getActiveUnit()` and `copyUnitShareLink()` to `this.currentStudentId`.
   - Update `switchStudent()` to stop active quiz timers, clear `activeUnitId` / `_pendingNewUnit`, and exit unit-specific views (`study`, `quiz`, `progression`).
   - Scope `exportData()` to the active student profile and strip raw media attachments by default.
5. **Gemini API Key Transport & DOM Hygiene (`ai-doc-pipeline-builder`)**
   - Pass the user's Gemini key via the `x-goog-api-key` header instead of `?key=` URL query parameters (`bundle.js:1071, 1147`).
   - Stop interpolating `currentKey` into `innerHTML` `value="..."` attributes (`bundle.js:4233, 4340`).

### P1 — PII Minimization & Supply-Chain Hardening
6. **PII-Minimized Prompts, Share Links & Static HTML (`ai-doc-pipeline-builder`, `state-quiz-builder`)**
   - Replace minor first names in `index.html`, Gemini prompts, and share URLs (`?student=`) with opaque profile IDs / age bands, and strip `attempts` from `#unit_data=` share payloads.
   - Stop sending local filenames (`p.name`) to Gemini and instruct Gemini never to echo personal identifiers.
7. **CDN SRI, Referrer Policy & CSP (`frontend-ui-builder`, `system-architect`)**
   - Add `<meta name="referrer" content="no-referrer">` to `index.html`.
   - Add SRI `integrity` + `crossorigin="anonymous"` to pinned CDN scripts (`canvas-confetti`, `mammoth`, `pdf.min.js`) and plan static Tailwind CSS + CSP (`<meta http-equiv="Content-Security-Policy">`).

---

## 3. Acceptance Criteria
- [x] Local Ollama QA (`qwen2.5:3b-64k` sequential pass) reports `PASS`.
- [x] Agent #07 (`privacy-pii-auditor`) and Agent #08 (`appsec-pci-auditor`) both return `PASS`.
- [x] Secret-hygiene scan (`dadwork-release-gate`) passes prior to GitHub Pages deploy.
