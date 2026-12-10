---
description: Mandatory security, student PII isolation, XSS DOM sanitization, and hosted-field PCI payment boundary rules for DadWork App.
---

# Security, Student PII & Payment Boundary Rules

All agents in the 11-agent hierarchy (`gemini-4-hydrogen` orchestrator/builders, `gemini-4-neon` architect/security auditors, and local Ollama `codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b` QA) MUST enforce these rules on every change in `DadWork App`.

---

## 1. Strict Student PII Isolation

1. **Profile Isolation**:
   - Keep every student's study units, quiz attempts, progression history, and uploaded homework pages strictly scoped to their `studentId`.
   - Never cross-contaminate state between student profiles or leak another student's data in UI views, exports, or share links.
2. **Metadata & EXIF Stripping**:
   - All uploaded camera photos and images MUST be re-encoded through the canvas pipeline (`compressImageFile`) before storage or API transmission to strip EXIF GPS coordinates, timestamps, and device metadata.
3. **Minimal Data in AI & Share Links**:
   - Never include full legal names, last names, school names, home addresses, phone numbers, or birthdates in Gemini prompts, console logs, error modals, or shareable URLs.
   - Use opaque IDs and age-band descriptors (e.g., Elementary / Middle School) where needed.
4. **Local-Only QA for Student Samples**:
   - Never send real student homework images, handwriting, or quiz logs to external cloud QA or analytics endpoints. Use local Ollama models (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`) for local verification.
5. **Credential & Secret Hygiene**:
   - Never hardcode or commit Gemini API keys, GitHub PATs, or payment keys in source files, docs, or `.git/config`.
   - Never include `dadwork_gemini_api_key` in JSON data exports (`exportData`).

---

## 2. XSS DOM Sanitization

1. **Treat All External & User Data as Untrusted**:
   - Untrusted sources include: user-typed text (topics, notes, quiz answers), uploaded filenames, extracted PDF/DOCX/TXT content, URL query/hash parameters, `localStorage` imports, API error messages, and **all AI-generated JSON fields** (`title`, `notes`, `studyGuide`, `memorizationItems`, `quizQuestions`, `explanation`).
2. **Safe DOM Insertion**:
   - Prefer `element.textContent` and DOM element builders over `innerHTML`.
   - Whenever HTML template interpolation is used, wrap every untrusted value in a centralized `escapeHtml()` utility that escapes `&`, `<`, `>`, `"`, `'`, and `` ` ``.
3. **Eliminate Unsafe Inline Handlers**:
   - Never interpolate untrusted or dynamic strings into inline `onclick="..."`, `onerror="..."`, or `href="javascript:..."` attributes.
   - Use `data-*` attributes (with escaped values) paired with delegated `addEventListener` handlers.
4. **URI & Media Allowlisting**:
   - External links must start with `https://` and include `rel="noopener noreferrer"`.
   - Inline image `src` attributes must only accept validated `data:image/(jpeg|png|webp|gif);base64,` URIs or trusted local asset paths.
5. **Forbidden APIs**:
   - Do not use `eval()`, `new Function()`, `document.write()`, `insertAdjacentHTML()` with unsanitized strings, or `setTimeout`/`setInterval` with string arguments.

---

## 3. Hosted-Field PCI DSS Payment Boundaries

1. **SAQ-A Hosted Fields Only**:
   - Any payment, subscription, or donation flow MUST use PCI-compliant hosted fields or hosted checkout pages (e.g., Stripe Elements / Stripe Checkout, PayPal Hosted Fields, or Google Play Billing).
2. **Zero Cardholder Data (CHD) Exposure**:
   - Never create raw `<input>` fields in DadWork HTML for credit card numbers (PAN), CVV/CVC, or card expiration dates.
   - Never store, log, or cache any cardholder data or payment tokens in `localStorage`, `sessionStorage`, IndexedDB, URL parameters, or console logs.
3. **Boundary & Parent-Gate Isolation**:
   - Keep payment UI strictly separated from student study/quiz routes and behind a parent confirmation/authentication boundary.
   - Load PSP scripts exclusively over `https://` from official PSP domains; never proxy or self-host PSP payment SDKs.
4. **No Client-Only Entitlement Trust**:
   - Never grant paid access solely based on mutable client-side `localStorage` booleans or URL query flags; require server-side webhook verification for any production billing tier.

---

## 4. Audit & Review Gate

- Every PR or commit modifying DOM rendering, file/image ingestion, AI prompts, storage schemas, or payment flows MUST pass:
  1. **Local Ollama QA**: `codegemma:2b` (syntax/diff), `qwen2.5:3b-64k` (full-file regression), `gemma3:4b` (UX/edge cases).
  2. **Security Audit (`gemini-4-neon`)**: Verification against Sections 1–3 of this rule file before release.
