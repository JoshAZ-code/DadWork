# Phase 4 Engineering Log: Zero-Setup Firebase Config & Cloud Firestore Sync

- **Date**: 2026-12-10
- **Architecture Decision**: [ADR-004-Firestore-Sync-and-Security-Rules.md](../02-Architecture/ADR-004-Firestore-Sync-and-Security-Rules.md)
- **Product Spec**: [Phase-4-Firestore-Sync-Spec.md](../01-Product/Phase-4-Firestore-Sync-Spec.md)

## 1. Changes Implemented

1. **Zero-Setup Firebase Config (`firebase-config.js`, `index.html`)**:
   - Baked the public Firebase Web App configuration (`projectId: "dadwork"`) into `firebase-config.js` (`window.DADWORK_FIREBASE_CONFIG`) and loaded it in `index.html` prior to `bundle.js?v=20261209c`.
   - Removed the manual Firebase Config card and handlers from Parent Settings (`renderSettingsView()`), replacing them with a read-only `☁️ Cloud Sync Active` / `Local Demo Mode` status pill and a `Sync Now` button.
   - Updated `renderStudentAuthView()` with Cloud Sync pairing guidance when `provider === 'firebase'` and no local family cache is present on a student device.
2. **Firestore REST Client & Token Lifecycle (`bundle.js`)**:
   - Implemented `FirebaseAuthAdapter` token persistence in `sessionStorage` (`dadwork_firebase_tokens_v1`), single-flight `refreshIdToken()` via `securetoken.googleapis.com/v1/token`, and fail-closed `DadWorkAuth.getSession()`.
   - Implemented `FirestoreSyncClient` (`getFamily`, `findFamilyByOwnerUid`, `createFamily`, `updateFamilyStudents`, `fetchAllUnits`, `fetchUnitsForStudent`, `upsertUnit`, `deleteUnit`, `syncUnitAttempts`) with a 200 KB document size guard (`prepareUnitForFirestore`).
   - Wired cross-device sync into `signUpParent`, `signInParent`, `signInStudent`, `updateStudentPin`, `confirmAndSavePendingUnit`, `renderQuizContainer`, `resetDefaults`, and `DadWorkApp.init()`, while keeping 1-click `DAD-2026` local demo coexistence intact.
3. **Production Security Rules (`firestore.rules`) & User Docs**:
   - Created `firestore.rules` enforcing owner-gated family/unit writes, exact-ID family lookup (no `allow list: if true`), and constrained student `attempts` updates.
   - Updated `Docs/04-User-Docs/Home-Page-MVP-User-Guide.md`.

## 2. Verification & Release Gate

- **Inline Event Handler Scan**: `0` matches in `bundle.js` and `index.html`.
- **Legacy Minor Name Scan**: `0` matches in `bundle.js`, `index.html`, `firebase-config.js`, and `firestore.rules`.
- **Local Ollama QA (`qwen2.5:3b-64k`)**: Verified `firestore.rules` syntax.
- **Agent #07 (`privacy-pii-auditor`, `gemini-4-neon`)**: **PASS** (student PII isolation, `sessionStorage` token isolation, 200 KB / EXIF-stripped media guards).
- **Agent #08 (`appsec-pci-auditor`, `gemini-4-neon`)**: **PASS** after extracting `sanitizeAttemptsList()`, coercing `renderUnitProgression` / `generateProgressionSVG` numeric fields, and validating `^DAD-[A-Z0-9]{4,8}$` before `getFamily` / `signInStudent` requests.
