# DadWork App — Product Roadmap & Prioritization

- **Status**: Drafted (Living Document)
- **Last Updated**: 2026-12-30
- **Current Baseline**: Phases 1–4 Complete & Live at [https://joshaz-code.github.io/DadWork/](https://joshaz-code.github.io/DadWork/)

---

## 1. Completed Foundation (Phases 1–4)

- **Phase 1**: 11-agent hierarchy (`AGENTS.md`), COPPA/PII & AppSec guardrails (`.agents/rules/security-pii.md`), and local Ollama QA + independent security gates.
- **Phase 2**: XSS DOM sanitization (`escapeHtml`, URL/image sanitizers), EXIF stripping on uploads, brute-force auth throttling, and multi-tenant auth foundation.
- **Phase 3**: Public Home Page MVP, Parent & Student portals, Sample Lesson preview, and 1-click local test accounts (`DAD-2026`).
- **Phase 4**: Zero-setup `firebase-config.js`, `FirestoreSyncClient` cross-device sync, `sessionStorage` parent token refresh, and production `firestore.rules`.

---

## 2. Target Release Stages

1. **Stage 1 — Private Beta Ready**: Reliable, hardened cross-device experience for the founder's family and a small group of trusted beta families.
2. **Stage 2 — Public Web Launch**: Self-serve parent onboarding with personalized child themes, parent tone, zero-friction AI scanning, and formal COPPA/privacy compliance.
3. **Stage 3 — Mobile App Stores & Monetization**: Native/packaged iOS & Android apps, hosted-field subscriptions (PCI SAQ-A), and experimental voice features.

---

## 3. Prioritized Feature Roadmap

### P0 — Verification & Cloud Auth Hardening *(Stage 1 Gate)*
- **Phase 4 End-to-End Smoke Test** *(deferred until post-vacation with sample packet)*: Verify live Parent Sign Up, homework upload, Student `DAD-XXXX` pairing, and quiz attempt sync across two devices, plus Google Cloud Console HTTP referrer restrictions on the Firebase Web API key.
- **Phase 5 Security Upgrade (per [ADR-004](../02-Architecture/ADR-004-Firestore-Sync-and-Security-Rules.md))**:
  - Lengthen Family Codes from `DAD-XXXX` to `DAD-XXXXXX+`.
  - Move Student PIN verification to a Firebase Cloud Function minting scoped Custom Tokens (`{ familyCode, role: 'student', studentId }`) so all Firestore `units` reads and `attempts` updates enforce `request.auth != null`.
- **Parent Unit Management UI**: Add **Edit Unit** and **Delete Unit** controls in the Parent Dashboard/Units view (wiring to `FirestoreSyncClient.deleteUnit`).

### P1 — Core Differentiation & Public Family UX *(Stage 1 → Stage 2)*
- **Flexible Child Profiles (1–4 Kids Initially; 5+ in Future Backlog)**: Replace the fixed 2-slot (`Elementary` / `Middle School`) pair with dynamic child profiles (up to 4 per family for storage/architecture; 5+ queued in future backlog) supporting Elementary, Middle, and High School levels, cross-device non-PII nicknames, avatars (with student self-edit in a future Student Dashboard iteration), and unique 4-digit PINs.
- **Interest-Driven Study Personalization ("Custom Learning Themes")**:
  - Allow parents upon signup (and in Settings) to define a set number of **non-PII personal interests/themes** per child (e.g., favorite sports teams, superheroes, games, books).
  - Automatically weave those saved interests into generated study guides, analogies, dad jokes, and quiz questions (both Gemini Vision and fallback builders).
- **Student Practice Area & Multi-Device Distribution**:
  - **Practice Area Inbox**: Dedicated student landing view organizing units into *New / Assigned*, *In Progress*, and *Mastered (80%+)*, with parent *Draft → Publish* control.
  - **Same-Device Handoff & "Hand Back" Lockout**: 1-tap *Hand Device to Student* enters a locked student session where finishing a quiz stays in the Student Practice Area (never auto-returning to Parent UX) and exiting requires parent re-authentication.
  - **Secure Deep Links & Printable PDF**: 1-tap *Share to Student* (via Web Share API / SMS / Email) using authenticated `?unit=<unitId>` deep links (no `.html` file attachments), plus optional **Print / Save as PDF** study sheets.
- **In-App Offline Mode & Reconnect Sync (PWA)**:
  - **PWA & Service Worker (`sw.js`)**: Cache static app shell assets (`index.html`, `bundle.js`, `styles.css`, `firebase-config.js`) for "Add to Home Screen" and offline launch (no API responses or parent tokens cached in SW).
  - **Per-Unit "Download for Offline"**: Explicit per-unit download button storing the guide, diagrams, and quiz locally with an *Offline Ready ✓* badge.
  - **Pending Sync Queue**: Offline quiz attempts are stored in `pendingSyncQueue` and automatically flushed to Firestore (`syncUnitAttempts`) when connectivity returns.
- **Homework Capture & Study Polish**: Clearer multi-page extraction progress, parent ability to edit/regenerate quiz questions after upload, due dates, and completion badges.
- **Parent Insights**: Weekly progress summary and weak-spot highlights across units.

### P2 — Tone Personalization, Zero-Friction AI & Trust *(Stage 2 Launch)*
- **Parent Tone Profiles (Text)**:
  - **Quick Persona Cards + Catchphrase**: 15-second setup choosing a base coaching style (*Encouraging Coach*, *Dad-Joke Comedian*, *Calm Tutor*, *Direct Pro*) + optional signature sign-off.
  - **Optional 2-Minute Calibration**: Short scenario prompts so the AI matches the parent's natural encouragement style and humor level without storing sensitive personal data.
- **Managed AI Backend Proxy**: Cloud Function proxy for Gemini Vision so public parents can scan homework out-of-the-box without creating their own Google AI Studio API key (while keeping BYO-key optional).
- **Account & Data Deletion**: Self-serve "Delete Family Account" purging Firebase Auth, Firestore `families/{familyCode}`, and `units`.
- **Formal Legal & COPPA Flows**: Published Privacy Policy, Terms of Service, and verifiable parental consent flow.

### P3 — Monetization, Mobile Stores & Experimental *(Stage 3)*
- **Subscriptions & Billing (PCI DSS SAQ-A)**: Hosted checkout / hosted fields (e.g., Stripe Checkout) for Managed AI tiers—raw cardholder data never touches DadWork JS or storage.
- **iOS & Android App Store Packaging**: Mobile distribution (PWA/Capacitor or native shell), push notifications for newly assigned study units, and store compliance.
- **Experimental — Audio Voice Enhancement**: Optional parent voice TTS / spoken encouragement recorded with explicit consent.

---

## 4. Operational & Agent Track (Parallel)
- **Agent #12 — Executive Assistant**: Define charter in `AGENTS.md` and `.agents/agents/12-executive-assistant.md` to keep the founder on track with daily checklists, pending admin tasks, and roadmap priorities (and optionally set as the default persona for **Red Mage** in Hermes).
