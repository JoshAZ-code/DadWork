# Phase 3 Engineering Log — Public Home Page MVP & Auth Adapter

- **Date**: 2026-12-09
- **Lead Orchestrator**: Agent #01 (`gemini-4-hydrogen`)
- **System Architect**: Agent #02 (`gemini-4-neon`) — [ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md](../02-Architecture/ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md)

---

## 1. Deliverables Built

- **Public Home Page (`home` view)** in `bundle.js`:
  - Dual entry CTAs: **Parent Sign Up / Sign In**, **Student Login**, and **Try Sample Lesson** (`sample-study`).
  - 3-step *How DadWork Works* overview, COPPA-aligned *Privacy & Kid-Safety* section, and *Privacy & COPPA Safety Summary* modal.
- **Auth Adapter (`LocalDemoAuthProvider` + `FirebaseAuthAdapter`)** in `bundle.js`:
  - `LocalDemoAuthProvider`: salted Web Crypto SHA-256 hashing (`sha256SaltedHex`), `constantTimeEqual()`, 30s brute-force throttle, `DAD-XXXX` family pairing code, 18+ parent confirmation on signup, and 1-click *Create Test Parent + Student Accounts* (`DAD-2026`, `1111`/`2222`).
  - `FirebaseAuthAdapter`: REST integration for Firebase Auth Email/Password (`identitytoolkit.googleapis.com`), Parent Settings UI for public Firebase Web config (rejecting service-account private keys), and explicit `connect-src` CSP entries in `index.html`.
- **Fail-Closed Parent vs. Student Role Isolation**:
  - `isViewAllowed()`, `getStudent()`, `getStudentUnits()`, `getActiveUnit()`, `QuizRunner` (`allowShareToDad` / `allowViewProgression`), and parent-only guards on `upload`, `settings`, `switchStudent`, `exportData`, `resetDefaults`, `copyUnitShareLink`, and AI/packet handlers.
- **User Documentation**:
  - [Home-Page-MVP-User-Guide.md](../04-User-Docs/Home-Page-MVP-User-Guide.md)

---

## 2. Verification & Gate Verdicts

| Gate | Agent / Model | Verdict | Notes |
|---|---|---|---|
| **Syntax Balance Check** | `python3` scanner | **PASS** | `bundle.js: OK`, `tailwind-config.js: OK`, zero inline `on*=` handlers. |
| **Local Regression QA** | Agent #10 (`ollama:qwen2.5:3b-64k`) | **PASS** | Verified `home` default routing, `student` role blocks, `QuizRunner` sample gating, and delegated forms. |
| **AppSec & PCI Audit** | Agent #08 (`gemini-4-neon`, read-only) | **PASS** | Verified zero inline handlers, `escapeHtml()` coverage, CSP `connect-src`, and PCI SAQ-A boundary. |
| **Privacy & PII Audit** | Agent #07 (`gemini-4-neon`, read-only) | **PASS** | Verified COPPA parent-led signup, salted SHA-256 hashing, sample-preview isolation, and parent guards. |
| **Secret Hygiene Scan** | `dadwork-release-gate` | **PASS** | Zero hardcoded keys/PATs; clean `.git/config` remote URL. |
