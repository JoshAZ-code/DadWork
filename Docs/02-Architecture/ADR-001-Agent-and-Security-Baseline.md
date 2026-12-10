# ADR-001: Multi-Agent Hierarchy and Security Baseline

- **Status**: Accepted
- **Date**: 2026-12-07
- **Decision Makers**: System Architect (`gemini-4-neon`), Lead Orchestrator (`gemini-4-hydrogen`), Security Auditors (`gemini-4-neon`)
- **Applies To**: `DadWork App` (all client code, AI pipelines, documentation, and future payment integrations)

---

## 1. Context

DadWork is an interactive homework, study guide, and quiz web application used by parents and elementary/middle-school students. It processes sensitive inputs—including photographs of handwritten student worksheets, PDFs, Word documents, and quiz performance histories—directly in the browser (`bundle.js`, `index.html`) with optional calls to Google Gemini Vision and static hosting on GitHub Pages.

As the codebase grows and prepares for multi-device sharing and potential future monetization, we need:
1. A disciplined **11-agent development, security, and local QA hierarchy** that balances capability, audit independence, and privacy.
2. Hard architectural boundaries for **student PII isolation**, **XSS DOM sanitization**, and **hosted-field PCI DSS payment isolation**.

---

## 2. Decision

### 2.1 Eleven-Agent Hierarchy & Model Allocation

We standardize on an 11-agent operating model with strict separation between **building**, **auditing**, and **local QA**:

1. **Orchestration & Builders (`gemini-4-hydrogen`) — 5 Agents**:
   - **Lead Orchestrator**: Task planning, routing, and release gate enforcement.
   - **Frontend & UI Builder**: Tailwind views, diagram components, and safe DOM rendering.
   - **AI & Document Pipeline Builder**: Gemini Vision REST client, canvas compression, PDF.js/Mammoth.js text extraction, and offline fallback unit generation.
   - **State, Quiz & Progression Builder**: `QuizRunner`, flashcards, attempt progression analytics, and `localStorage` state management.
   - **Docs & Release Builder**: `Docs/` artifacts, release checklists, and GitHub Pages hygiene.

2. **Architecture & Security Auditors (`gemini-4-neon`) — 3 Agents**:
   - **System Architect**: Owns ADRs, trust boundaries, data schemas, and integration contracts.
   - **Privacy & PII Security Auditor**: Reviews student data isolation, metadata stripping, URL safety, and credential hygiene.
   - **AppSec & Payment Boundary Auditor**: Reviews DOM XSS defenses, third-party script security, and PCI payment boundaries.
   - *Independence Rule*: Security Auditors must never be the same agent that authored the code under review.

3. **Local Ollama QA Tier (100% On-Device) — 3 Agents**:
   - **`codegemma:2b` (Fast Static & Diff QA)**: Rapid syntax, lint, and diff verification on every edit.
   - **`qwen2.5:3b-64k` (Long-Context Regression QA)**: Whole-file (`bundle.js`) semantic review, state-machine consistency, and REST payload schema verification.
   - **`gemma3:4b` (UX, Persona & Edge-Case QA)**: Validates student-facing tone, quiz quality, and offline/error UX flows.

### 2.2 Strict Student PII Isolation

- **Per-Profile Partitioning**: Student records, uploaded packet previews, and quiz attempt histories must remain strictly partitioned by opaque student identifiers (e.g., `studentId`), never merged across profiles or exposed in global error messages.
- **Data Minimization & EXIF Stripping**: All camera/photo uploads must pass through canvas re-encoding (`compressImageFile`) prior to storage or AI transmission, which strips EXIF GPS coordinates, device identifiers, and camera metadata.
- **External AI Boundary**: Only the minimum necessary worksheet content is transmitted to Google Gemini Vision. Prompts must not request or echo sensitive personal details (last names, school names, home addresses, birthdates).
- **Local-Only QA**: QA reviews involving realistic homework samples must run exclusively on the local Ollama models (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`) so no student data leaves the device.
- **Zero Persisted Secrets**: User-supplied Gemini API keys remain strictly in device-local `localStorage` and are never embedded in source files, URLs, exported JSON backups, or Git commits.

### 2.3 XSS DOM Sanitization Baseline

Because DadWork renders dynamic HTML templates in vanilla JavaScript from multiple untrusted sources—parent inputs, filenames, PDF/DOCX extracted text, URL parameters, and LLM JSON responses—all DOM rendering must adhere to a strict defense-in-depth baseline:

- **Default to Safe Sinks**: Use `textContent`, `innerText`, and programmatic DOM creation (`document.createElement`) over `innerHTML` wherever possible.
- **Mandatory HTML Escaping**: Any untrusted string interpolated into an HTML template string MUST pass through a centralized `escapeHtml(str)` helper escaping `&`, `<`, `>`, `"`, `'`, and `` ` ``.
- **No Untrusted Inline Handlers**: Never interpolate dynamic values (such as `unit.id`, `wordToSpell`, filenames, or AI text) directly into inline `onclick="..."` strings. Migrate interactive elements to `data-*` attributes with delegated event listeners.
- **URL & Media Validation**: Restrict external links to `https://` and image `src` values to validated `data:image/(jpeg|png|webp|gif);base64,` or trusted relative paths. Reject `javascript:` and `data:text/html` URIs.
- **Zero Dynamic Code Execution**: `eval()`, `new Function()`, `document.write()`, and `setTimeout(string)` are strictly prohibited.

### 2.4 Hosted-Field PCI DSS Payment Boundaries

If DadWork introduces paid plans, family subscriptions, or one-time purchases, the system must remain within **PCI DSS SAQ-A** scope:

- **Hosted Fields / Hosted Checkout Only**: Payment card collection must occur exclusively inside PSP-hosted iframes (e.g., Stripe Elements / Stripe Checkout, PayPal Hosted Fields) or native platform billing (Google Play Billing).
- **Zero Cardholder Data (CHD) Touch**: DadWork JavaScript, DOM inputs, `localStorage`, `sessionStorage`, URL query strings, and logs must never read, store, transmit, or log PAN, CVV/CVC, or card expiration dates.
- **Origin & UI Isolation**: Payment views must be isolated from student study/quiz views and parent-gated so minors cannot trigger checkout flows.
- **Server-Verified Entitlements**: Paid entitlements must never be trusted solely from client-side `localStorage` flags or URL parameters; any future paid backend must verify signed PSP webhooks before unlocking features.

---

## 3. Consequences

### Positive
- Clear accountability across building (`gemini-4-hydrogen`), architecture/security auditing (`gemini-4-neon`), and zero-cost local QA (Ollama).
- Strong protection for minors' educational data and elimination of stored/reflected XSS vectors from AI outputs and uploaded documents.
- Prevents accidental PCI DSS scope expansion if monetization is added later.

### Trade-offs & Follow-up Work
- Existing inline `onclick` handlers and raw template interpolations in `bundle.js` will need incremental refactoring by the Frontend Builder to reach 100% compliance with Section 2.3.
- Local Ollama models must be pulled and available in the local runtime for Tier 4 QA automation.
