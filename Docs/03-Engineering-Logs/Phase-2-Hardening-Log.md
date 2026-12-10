# Phase 2 Engineering Log — Security, PII & XSS Hardening

- **Date**: 2026-12-09
- **Lead Orchestrator**: Agent #01 (`gemini-4-hydrogen`)
- **System Architect**: Agent #02 (`gemini-4-neon`) — [ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md](../02-Architecture/ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md)

---

## 1. Implemented Changes

- **`index.html` & `tailwind-config.js`**:
  - Extracted inline Tailwind config into `tailwind-config.js` to remove `script-src 'unsafe-inline'`.
  - Added `<meta name="referrer" content="no-referrer">` and `<meta http-equiv="Content-Security-Policy" ...>` pinning exact CDN script URLs and `worker-src`.
  - Added SHA-384 SRI `integrity` and `crossorigin="anonymous"` to `canvas-confetti@1.6.0`, `mammoth/1.6.0`, and `pdf.js/3.11.174`.
  - Removed hardcoded minor names from `<meta name="description">` and `<footer>`.
- **`bundle.js`**:
  - Added `escapeHtml()`, `sanitizeImageSrc()`, `sanitizeDownloadUri()`, `sanitizeErrorMessage()`, `sanitizePiiText()`, and `sanitizeUnitObject()`.
  - Migrated all interactive controls to `data-action` / `data-change-action` / `data-drop-zone` delegated listeners in `bindDelegatedEvents()` (zero inline `on*=` handlers).
  - Added `openImagePreviewModal()` replacing `window.open()` and added `rel="noopener noreferrer"` on packet links.
  - Enforced fail-closed `compressImageFile()` EXIF stripping and strict MIME/extension allowlist in `addFilesToPacket()` (keeping PDF/video payloads in `transientData` memory only).
  - Moved Gemini API key transport to `x-goog-api-key` header, stopped rendering saved keys into `innerHTML`, replaced raw filenames with opaque labels (`Page N`, `PDF Document N`), and scrubbed PII from Gemini prompts and `textPreview`.
  - Enforced strict `studentId` isolation (`student_es`, `student_ms`) across `getActiveUnit()`, `switchStudent()`, `copyUnitShareLink()`, `shareResultToDad()`, `exportData()`, and `checkForSharedUrlUnit()`, with `migrateLegacyProfiles()` and local-only `dadwork_profile_names` in Settings.

---

## 2. Verification & Gate Verdicts

| Gate | Agent / Model | Verdict | Notes |
|---|---|---|---|
| **Syntax Balance Check** | `python3` scanner | **PASS** | `tailwind-config.js: OK (stack=0)`, `bundle.js: OK`, zero inline `on*=` handlers. |
| **Local Regression QA** | Agent #10 (`ollama:qwen2.5:3b-64k`) | **PASS** | Verified `migrateLegacyProfiles()`, `checkForSharedUrlUnit()`, and delegated handlers. |
| **Local UX & Persona QA** | Agent #11 (`ollama:qwen2.5:3b` fallback) | **PASS** | Confirmed kid-friendly local display nicknames and clean in-app preview modal. |
| **Privacy & PII Audit** | Agent #07 (`gemini-4-neon`, read-only) | **PASS** | Verified all 5 re-audit items and Section 1 compliance. |
| **AppSec & PCI Audit** | Agent #08 (`gemini-4-neon`, read-only) | **PASS** | Verified all 5 re-audit items, zero forbidden APIs, and PCI SAQ-A boundary intact. |
| **Secret Hygiene Scan** | `dadwork-release-gate` | **PASS** | Zero hardcoded keys/PATs; clean `.git/config` remote URL. |

---

## 3. Non-Blocking Follow-Ups
- Compile static Tailwind CSS into `styles.css` (and consider self-hosting pinned JS/worker libs) in a future build-tooling sprint to eliminate `cdn.tailwindcss.com` and `style-src 'unsafe-inline'`.
- Clean up or archive legacy unreferenced root ES modules (`app.js`, `profiles.js`, `gemini.js`, `progression.js`, `quiz.js`, `study.js`) and `README.md` references.
