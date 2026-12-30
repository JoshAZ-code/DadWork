# Phase 5 Feature Summary: Cloud Function Student Auth, 6-Char Family Codes & Unit Management UI

- **Date**: 2026-12-30
- **Product Spec**: [Phase-5-Cloud-Auth-and-Unit-Management-Spec.md](../01-Product/Phase-5-Cloud-Auth-and-Unit-Management-Spec.md)
- **Architecture Decision**: [ADR-005-Cloud-Function-Student-Auth.md](../02-Architecture/ADR-005-Cloud-Function-Student-Auth.md)

---

## 1. End-to-End Agent Work Breakdown

| Agent # | Role | Deliverables & Actions Executed |
|---|---|---|
| **#01** | **Lead Orchestrator** | Scoped Phase 5, drafted [Phase-5-Cloud-Auth-and-Unit-Management-Spec.md](../01-Product/Phase-5-Cloud-Auth-and-Unit-Management-Spec.md), verified VM tooling, coordinated builders/QA/auditors, and enforced rollout order. |
| **#02** | **System Architect** (`gemini-4-neon`) | Authored [ADR-005-Cloud-Function-Student-Auth.md](../02-Architecture/ADR-005-Cloud-Function-Student-Auth.md): designed `verifyStudentPin` v2 HTTPS Cloud Function, Firestore-backed `authRateLimits` transactions, Custom Token claim model, `firestore.rules` lockdown, and Edit/Delete Unit UI contracts. |
| **#03** | **Frontend & UI Builder** | Updated [index.html](../../index.html) CSP `connect-src` (`*.cloudfunctions.net`, `*.run.app`) and cache-busting `?v=20261230a`; added parent-only Edit/Delete unit buttons, Edit Unit modal, and Delete confirmation modal in [bundle.js](../../bundle.js); updated student login placeholder to `e.g. DAD-7K9P2M`. |
| **#04** | **AI & Document / Cloud Pipeline Builder** | Created [firebase.json](../../firebase.json), [functions/package.json](../../functions/package.json), and [functions/index.js](../../functions/index.js) (`verifyStudentPin` with strict CORS allowlist, `crypto.timingSafeEqual`, transactional `authRateLimits`, and IAM-signed Custom Tokens); updated [.gitignore](../../.gitignore). |
| **#05** | **State, Quiz & Progression Builder** | Upgraded `generateFamilyCode()` to 6 chars (`DAD-XXXXXX`), extended `sanitizeErrorMessage()` (`customToken`, `pin`) and `sanitizeUnitObject()` (`gradeLevel`), added `FirebaseAuthAdapter.signInStudentWithCloudFunction()`, enforced `idToken` on all `FirestoreSyncClient` calls and `DadWorkAuth.getSession()` for both roles, preserved `DAD-2026` local demo, and wired `saveEditedUnit()` / `deleteUnit()`. |
| **#06** | **Docs & Release Builder** | Hardened [firestore.rules](../../firestore.rules) (`request.auth != null` everywhere, nested `students` schema checks, `authRateLimits` lock), updated [Home-Page-MVP-User-Guide.md](../04-User-Docs/Home-Page-MVP-User-Guide.md), and authored this Feature Summary. |
| **#07** | **Privacy & PII Security Auditor** (`gemini-4-neon`) | Independent audit verifying zero minor names/raw emails/PINs/raw IPs in Firestore, `authRateLimits`, or logs, no `salt`/`pinHash` caching on student devices, and `DAD-2026` isolation. |
| **#08** | **AppSec & Payment Boundary Auditor** (`gemini-4-neon`) | Independent audit verifying `verifyStudentPin` CORS/timingSafeEqual/rate-limiting, `firestore.rules` student claim scoping, `idToken` enforcement, and XSS safety in Edit/Delete unit modals. |
| **#09–#11** | **Local Ollama QA** | Sequential local verification (`qwen2.5:3b-64k`) of `functions/index.js`, `firestore.rules`, and client auth/sync changes. |

---

## 2. Deployment & Rollout Checklist (Blaze Plan)

> [!IMPORTANT]
> Deploy the Cloud Function **before** publishing the stricter `firestore.rules` so live student logins do not fail during cutover.

1. Install Firebase CLI (on a machine with Node.js 20+):
   ```bash
   npm install -g firebase-tools
   firebase login
   ```
2. Install function dependencies & deploy `verifyStudentPin` first:
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions:verifyStudentPin --project dadwork
   ```
   *(If `createCustomToken` reports an IAM signing permission error on first run, enable `iamcredentials.googleapis.com` and grant the Cloud Run runtime service account `roles/iam.serviceAccountTokenCreator` in Google Cloud Console.)*
3. Publish the hardened `firestore.rules`:
   ```bash
   firebase deploy --only firestore:rules --project dadwork
   ```
   *(Or paste [firestore.rules](../../firestore.rules) in Firebase Console → Firestore Database → Rules → Publish.)*
4. Enable Firestore TTL policy on collection `authRateLimits`, field `expiresAt` in Firebase Console for automatic rate-limit document cleanup.
