# ADR-004: Zero-Setup Firebase Config, Firestore REST Sync & Security Rules

- **Status**: Accepted (Ready for Build)
- **Date**: 2026-12-10
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md), [ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md](./ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md), [ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md](./ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md)
- **Implements**: [Phase-4-Firestore-Sync-Spec.md](../01-Product/Phase-4-Firestore-Sync-Spec.md)
- **Applies To**: `firebase-config.js`, `index.html`, `bundle.js`, `firestore.rules`, and `Docs/04-User-Docs/`

---

## 1. Context

Phase 3 ([ADR-003](./ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md)) introduced the public Home Page, role-scoped routing, `LocalDemoAuthProvider`, and a manual `FirebaseAuthAdapter` configured via Parent Settings (`dadwork_firebase_config`). However:

1. Public parents cannot connect to Cloud Sync out of the box without manually pasting Firebase config keys in Settings.
2. Parent Sign In currently creates a random `familyCode` when `dadwork_family_account_v1` is absent on a new device instead of discovering the family's existing Firestore pairing record.
3. Study units and quiz `attempts` are not yet persisted to or synced from Cloud Firestore across Parent and Student devices.
4. Parent Firebase Auth sessions lack `refreshToken` lifecycle handling (`securetoken.googleapis.com`).

Phase 4 establishes the zero-setup `firebase-config.js` contract, the CSP-compliant `FirestoreSyncClient` REST layer, Parent/Student token & pairing flows, and production `firestore.rules`.

---

## 2. `firebase-config.js` Contract & Settings UI Cleanup

### 2.1 `firebase-config.js` Global Contract

Create (or verify) `firebase-config.js` at the repository root and load it in `index.html` **before** `bundle.js` (compatible with existing `script-src 'self'` in `<meta http-equiv="Content-Security-Policy">`):

```html
<script src="firebase-config.js?v=20261209c"></script>
<script src="bundle.js?v=20261209c"></script>
```

`firebase-config.js` exports a frozen public Firebase Web App configuration object:

```js
window.DADWORK_FIREBASE_CONFIG = Object.freeze({
  apiKey: "<PUBLIC_WEB_API_KEY>",
  authDomain: "dadwork.firebaseapp.com",
  projectId: "dadwork",
  storageBucket: "dadwork.firebasestorage.app",
  messagingSenderId: "<SENDER_ID>",
  appId: "<APP_ID>",
  measurementId: "<MEASUREMENT_ID>"
});
```

- **Strict Public-Only & Zero-Tracking Rule**: Only standard public Firebase Web App fields (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`, `measurementId`) are permitted. Restrict the Web API key in Google Cloud Console by HTTP referrer (`https://joshaz-code.github.io/*` and `http://localhost/*`). Never include Service Account fields (`private_key`, `client_email`, `service_account`). `measurementId` is retained solely for canonical Firebase config parity; DadWork does **not** load `gtag.js` / Google Analytics (preserving COPPA zero-tracking and `index.html` CSP).
- **`FirebaseAuthAdapter.getConfig()` Resolution**:
  1. Read `window.DADWORK_FIREBASE_CONFIG`.
  2. Validate non-empty `apiKey` and `projectId`, reject placeholder strings (e.g., `REPLACE_ME`, `<...>`) and retain ADR-003's service-account rejection checks (`private_key`, `client_email`, `service_account`, `gserviceaccount.com`).
  3. Ignore/stop reading `localStorage['dadwork_firebase_config']` for config overrides so stale test keys never break public users.

### 2.2 Settings & Student Login UI Cleanup (`bundle.js`)

1. **Remove Manual Firebase Config UI**:
   - Remove the `"Firebase Auth & Firestore Config"` card from `renderSettingsView()`.
   - Remove `handleSaveFirebaseConfig()`, `handleClearFirebaseConfig()`, and `save-firebase-config` / `clear-firebase-config` cases from `bindDelegatedEvents()`.
   - Display a compact read-only Cloud Sync status pill (`Cloud Sync Active` vs `Local Demo Mode`) and an optional `"Sync Now"` button (`data-action="sync-now"`) inside the existing **Family Pairing & Student PINs** card.
2. **Cross-Device Student Login Banner (`renderStudentAuthView()`)**:
   - When `DadWorkAuth.getProviderName() === 'firebase'` and local `summary.familyCode` is empty (typical on a student's separate device), replace the `"No family account on this device yet"` warning with an informational prompt instructing the student to enter their Parent's `Family Code` + `4-digit PIN`.

---

## 3. Firestore REST Client (`FirestoreSyncClient`) & Data Model

### 3.1 REST Transport & Value Serialization

`FirestoreSyncClient` in `bundle.js` uses `fetch()` directly against the Firestore REST API v1 so **no external Firebase JS SDK scripts** are added to `index.html`:

- **Base URL**:
  `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/databases/(default)/documents`
- **Request Headers**:
  - Authenticated Parent requests: `Authorization: Bearer ${idToken}`, `Content-Type: application/json`.
  - Unauthenticated Student pairing / `attempts` PATCH / unit reads: `X-Goog-Api-Key: ${cfg.apiKey}`, `Content-Type: application/json` (avoids exposing `?key=` in URLs; `sanitizeErrorMessage()` still redacts `AIza...`, `?key=`, `idToken`, `refreshToken`, and `Bearer <token>`).
- **Recursive Codec Helpers**:
  - `toFirestoreValue(val)` / `toFirestoreFields(obj)` maps JS primitives, arrays (`arrayValue.values`), and plain objects (`mapValue.fields`) into Firestore REST typed fields (`stringValue`, `integerValue` / `doubleValue`, `booleanValue`, `nullValue`).
  - `fromFirestoreValue(field)` / `fromFirestoreDoc(doc)` decodes Firestore REST documents back into plain JS objects (extracting document ID from `doc.name.split('/').pop()` if needed).

### 3.2 Firestore Document Schemas (COPPA / PII Minimal)

```text
families/{familyCode}
  └── units/{unitId}
```

#### A. `families/{familyCode}`

```json
{
  "ownerUid": "firebase-parent-uid",
  "familyCode": "DAD-4829",
  "salt": "32-hex-chars",
  "emailMasked": "pa***@example.com",
  "students": {
    "student_es": { "pinHash": "64-hex-chars", "gradeBand": "Elementary School" },
    "student_ms": { "pinHash": "64-hex-chars", "gradeBand": "Middle School" }
  },
  "createdAt": "2026-12-10T04:30:00.000Z",
  "updatedAt": "2026-12-10T04:30:00.000Z"
}
```

- **Strict Prohibitions**: Never store child real names, local display nicknames (`dadwork_profile_names` stays device-local), raw parent `email`, `emailHash`, `passwordHash`, plaintext student PINs, Gemini API keys, or Firebase tokens in `families/{familyCode}`.

#### B. `families/{familyCode}/units/{unitId}`

- Produced via `prepareUnitForFirestore(unit)`:
  1. Baseline sanitization: `sanitizeUnitObject(unit, unit.studentId, true)` (strips `sourcePages` and `sourcePhotoUrl`, keeping doc size ~3–15 KB).
  2. Optional compressed-thumbnail retention: if compressed, EXIF-stripped JPEG `sourcePages` thumbnails are included (`sanitizeUnitObject(unit, unit.studentId, false)`), compute UTF-8 JSON byte length; if `> 204,800` bytes (**200 KB cap**), automatically re-run `sanitizeUnitObject(unit, unit.studentId, true)` so documents stay well under Firestore's 1 MiB limit.
  3. Attach `updatedAt: new Date().toISOString()`.
- **Local Media Preservation on Merge**: When pulling remote units back onto the parent's device (`mergeUnits()`), if a local unit already holds `sourcePages` / `sourcePhotoUrl` and the remote document has empty `sourcePages`, preserve the local `sourcePages` / `sourcePhotoUrl` while taking remote metadata and merged `attempts`.
- **Untrusted Remote Sanitization**: Every unit fetched from Firestore MUST pass through `sanitizeUnitObject(decoded, decoded.studentId, false)` before entering `this.units`, `localStorage`, or DOM templates.
- **Starter Units Seeding**: On `signUpParent()` (and on `signInParent()` when Firestore `units` is empty), push `INITIAL_UNITS` (sanitized) to `families/{familyCode}/units/{unitId}` so quiz `attempts` on starter lessons also sync across devices.

#### C. Quiz `attempts` Sync (`families/{familyCode}/units/{unitId}`)

- When a student or parent completes a quiz (`QuizRunner` completion callback in `renderQuizContainer()`):
  1. Append `attemptRecord` locally and call `this.saveUnits()`.
  2. If `session.provider === 'firebase'`, call `FirestoreSyncClient.syncUnitAttempts(familyCode, unit, idTokenOrNull)`:
     - Fetch latest remote `attempts` (`GET .../families/${familyCode}/units/${unitId}`), merge with local `unit.attempts` deduplicated by `${attempt.timestamp}|${attempt.attemptNumber}`, sort chronologically, and cap to the most recent 50 entries (`.slice(-50)`).
     - Issue `PATCH .../families/${familyCode}/units/${unitId}?updateMask.fieldPaths=attempts&updateMask.fieldPaths=updatedAt` with `{ fields: toFirestoreFields({ attempts: mergedAttempts, updatedAt }) }`.
     - If the remote unit does not exist (`404`) or device is offline, keep the attempt in `localStorage` without interrupting the quiz results screen.

### 3.3 `FirestoreSyncClient` Method Surface

| Method | Endpoint / HTTP Verb | Caller | Purpose |
|---|---|---|---|
| `getFamily(familyCode)` | `GET .../families/${familyCode}` | Parent / Student | Fetch pairing salt & `pinHash` map (`404` -> `null`). |
| `findFamilyByOwnerUid(uid, idToken)` | `POST .../documents:runQuery` (`ownerUid == uid`, `limit: 1`) | Parent | Recover existing `familyCode` on a new device. |
| `createFamily(doc, idToken)` | `PATCH .../families/${familyCode}?currentDocument.exists=false` | Parent | Create family pairing doc; retry `generateFamilyCode()` up to 3× on `409`. |
| `updateFamilyStudents(familyCode, students, idToken)` | `PATCH .../families/${familyCode}?updateMask.fieldPaths=students&updateMask.fieldPaths=updatedAt` | Parent | Sync rotated student `pinHash` updates. |
| `fetchAllUnits(familyCode, idToken)` | `GET .../families/${familyCode}/units?pageSize=100` | Parent | Pull all family units across both student profiles. |
| `fetchUnitsForStudent(familyCode, studentId)` | `POST .../families/${familyCode}:runQuery` (`studentId == studentId`) | Student | Pull **only** units assigned to `session.studentId`. |
| `upsertUnit(familyCode, unit, idToken)` | `PATCH .../families/${familyCode}/units/${unitId}` | Parent | Create or overwrite sanitized unit in Firestore. |
| `deleteUnit(familyCode, unitId, idToken)` | `DELETE .../families/${familyCode}/units/${unitId}` | Parent | Delete unit when parent removes or resets units. |
| `syncUnitAttempts(familyCode, unit, idToken?)` | `PATCH .../families/${familyCode}/units/${unitId}?updateMask.fieldPaths=attempts&updateMask.fieldPaths=updatedAt` | Parent / Student | Merge & persist quiz `attempts` safely under rules constraint. |

---

## 4. Auth, Token Lifecycle & Cross-Device Pairing Flow

```mermaid
sequenceDiagram
  autonumber
  actor P as Parent (Device A)
  actor S as Student (Device B)
  participant Auth as Firebase Auth REST
  participant STS as securetoken.googleapis.com
  participant FS as Firestore REST

  P->>Auth: signUp / signInWithPassword
  Auth-->>P: uid, idToken, refreshToken, expiresIn
  Note over P: Store tokens in sessionStorage;<br/>AuthSession in dadwork_auth_session_v1
  P->>FS: runQuery families where ownerUid == uid (or createFamily)
  FS-->>P: families/{familyCode}
  P->>FS: PATCH units/{unitId} (Bearer idToken)

  S->>FS: GET families/{familyCode} (exact doc lookup)
  FS-->>S: { salt, students: { student_es, student_ms } }
  Note over S: Verify sha256SaltedHex(salt, pin)<br/>with constantTimeEqual()
  S->>FS: runQuery families/{familyCode}/units where studentId == session.studentId
  FS-->>S: Student-scoped units only
  Note over S: Student completes quiz
  S->>FS: PATCH units/{unitId}?updateMask=attempts,updatedAt

  Note over P: Later when idToken expires
  P->>STS: POST /v1/token (grant_type=refresh_token)
  STS-->>P: fresh id_token, refresh_token, expires_in
  P->>FS: GET families/{familyCode}/units (Bearer idToken)
  FS-->>P: Updated unit attempts visible on Dashboard
```

### 4.1 Token Storage & `refreshIdToken()` Contract

- **Session Split**:
  - `localStorage['dadwork_auth_session_v1']` stores non-secret `AuthSession`: `{ version: 1, role, studentId, familyCode, provider, uid, emailMasked, createdAt }`.
  - `sessionStorage['dadwork_firebase_tokens_v1']` stores parent-only Firebase credentials: `{ uid, idToken, refreshToken, expiresAt }`.
  - On `DadWorkAuth.getSession()`: if `provider === 'firebase' && role === 'parent'` and `sessionStorage['dadwork_firebase_tokens_v1']` lacks a `refreshToken`, fail closed (`return null`) so a reopened browser tab prompts fresh parent sign-in rather than leaving a child with lingering parent write tokens.
  - `signOut()`, `exportData()`, and `copyUnitShareLink()` strictly exclude/clear `dadwork_firebase_tokens_v1`.
- **`FirebaseAuthAdapter.refreshIdToken()`**:
  - Endpoint: `POST https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(cfg.apiKey)}` with body `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}` (`Content-Type: application/x-www-form-urlencoded`).
  - Note Firestore Auth REST casing: `securetoken.googleapis.com` returns **snake_case** (`id_token`, `refresh_token`, `expires_in`, `user_id`), whereas `identitytoolkit.googleapis.com` returns **camelCase** (`idToken`, `refreshToken`, `expiresIn`, `localId`).
  - Compute `expiresAt = Date.now() + (Number(expiresIn || 3600) * 1000) - 60000` (60s safety window).
  - Wrap `getValidIdToken()` with an in-flight `_refreshPromise` lock to deduplicate concurrent refreshes. On HTTP `400`/`401` (revoked token), clear tokens + session and prompt parent re-authentication.

### 4.2 Parent, Student & Local Demo Coexistence

1. **Parent Sign Up / Sign In (`firebase`)**:
   - `signUpParent`: Firebase `accounts:signUp` -> save tokens -> generate `salt`, `pinHash` for `student_es`/`student_ms`, and `familyCode` -> `createFamily()` -> seed initial units -> save `AuthSession`.
   - `signInParent`: Firebase `accounts:signInWithPassword` -> save tokens -> `findFamilyByOwnerUid(uid, idToken)` to recover existing `familyCode` (or provision if absent) -> `fetchAllUnits()` -> merge into `this.units` + `localStorage`.
2. **Student Sign In (`signInStudent`)**:
   - **1-Click Test Demo Bypass**: If `dadwork_family_account_v1` holds a local demo family (`provider === 'local' && familyCode === cleanCode`, e.g., `DAD-2026` from `"Create Test Parent + Student Accounts"`), authenticate locally without touching Firestore.
   - **Cloud Pairing**: Otherwise fetch `families/${cleanCode}` via `FirestoreSyncClient.getFamily(cleanCode)` (falling back to cached `dadwork_family_account_v1` only if network is offline). Verify `sha256SaltedHex(family.salt, cleanPin)` via `constantTimeEqual()`. Cache non-secret family metadata locally for offline use, set `AuthSession` (`role: 'student'`), call `fetchUnitsForStudent(cleanCode, normId)`, and merge **strictly** `normId` units (`u.studentId === normId`) into `this.units`. Sibling units are never fetched or exposed.
3. **App Boot Sync & Offline Resilience**:
   - On `DadWorkApp` boot (when `this.session?.provider === 'firebase'`), render immediately from `localStorage` cache and run non-blocking background sync (`fetchAllUnits` for parent; `fetchUnitsForStudent` for student), re-rendering only if remote state changed.

---

## 5. Production `firestore.rules` Design

Deploy the following `firestore.rules` file at repo root (and in Firebase Console → Firestore Database → Rules):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isSignedIn() {
      return request.auth != null;
    }

    function isValidStudentId(sid) {
      return sid in ['student_es', 'student_ms'];
    }

    function familyPath(familyCode) {
      return /databases/$(database)/documents/families/$(familyCode);
    }

    function isFamilyOwner(familyCode) {
      return isSignedIn()
        && exists(familyPath(familyCode))
        && get(familyPath(familyCode)).data.ownerUid == request.auth.uid;
    }

    match /families/{familyCode} {
      // Exact familyCode lookup only for student device pairing (NEVER allow list: if true)
      allow get: if true;

      // Authenticated parent cross-device familyCode discovery scoped strictly to own ownerUid
      allow list: if isSignedIn()
        && resource.data.ownerUid == request.auth.uid;

      // Only authenticated parents may create a family owned by their uid (zero raw PII/secrets)
      allow create: if isSignedIn()
        && familyCode.matches('^DAD-[A-Z0-9]{4,8}$')
        && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.familyCode == familyCode
        && request.resource.data.salt is string
        && request.resource.data.students is map
        && request.resource.data.students.keys().hasOnly(['student_es', 'student_ms'])
        && !('email' in request.resource.data)
        && !('emailHash' in request.resource.data)
        && !('passwordHash' in request.resource.data)
        && !('childName' in request.resource.data);

      // Only the owning parent may rotate PIN hashes or delete the family
      allow update: if isSignedIn()
        && resource.data.ownerUid == request.auth.uid
        && request.resource.data.ownerUid == resource.data.ownerUid
        && request.resource.data.familyCode == resource.data.familyCode
        && request.resource.data.students is map
        && request.resource.data.students.keys().hasOnly(['student_es', 'student_ms'])
        && !('email' in request.resource.data)
        && !('emailHash' in request.resource.data)
        && !('passwordHash' in request.resource.data)
        && !('childName' in request.resource.data);

      allow delete: if isSignedIn()
        && resource.data.ownerUid == request.auth.uid;

      match /units/{unitId} {
        // Parent or paired student possessing exact familyCode may read units inside that family
        allow read: if isFamilyOwner(familyCode)
          || exists(familyPath(familyCode));

        // Only owning parent may create or delete study units
        allow create: if isFamilyOwner(familyCode)
          && isValidStudentId(request.resource.data.studentId)
          && request.resource.data.id == unitId;

        allow delete: if isFamilyOwner(familyCode);

        // Owning parent has full update rights; paired student devices may ONLY update 'attempts' & 'updatedAt'
        allow update: if (
          isFamilyOwner(familyCode)
          && isValidStudentId(request.resource.data.studentId)
          && request.resource.data.id == resource.data.id
        ) || (
          exists(familyPath(familyCode))
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['attempts', 'updatedAt'])
          && request.resource.data.attempts is list
          && request.resource.data.attempts.size() <= 50
          && (!('attempts' in resource.data) || request.resource.data.attempts.size() >= resource.data.attempts.size())
          && (!('updatedAt' in request.resource.data) || request.resource.data.updatedAt is string)
        );
      }
    }

    // Fail closed on all other collections
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### Security Boundaries & Phase 5 Upgrade Path

- **No Cross-Family Enumeration**: `allow list` on `families` is denied unless `request.auth != null && resource.data.ownerUid == request.auth.uid`. Unauthenticated callers cannot scan or enumerate families.
- **Content Integrity**: Student devices cannot create units, delete units, reassign `studentId`, or modify lesson content/quiz questions (`affectedKeys().hasOnly(['attempts', 'updatedAt'])`) and cannot wipe existing quiz history (`attempts.size() >= resource.data.attempts.size()`).
- **Phase 5 Hardening Note**: Because client-side Student PIN verification relies on `families/{familyCode}` exact `get` and `DAD-XXXX` pairing codes (`32^4 ≈ 1.05M` codes), Phase 5 (prior to mobile app store launch) should lengthen codes to 6+ chars (`DAD-XXXXXX`) and move Student PIN verification into a Firebase Cloud Function (`verifyStudentPin`) minting scoped Custom Tokens (`{ familyCode, role: 'student', studentId }`) so `units` reads and `attempts` updates also enforce `request.auth != null`.

---

## 6. Builder Assignments & Verification Gate

1. **Builder #03 (`Frontend & UI Builder`)**:
   - Verify `firebase-config.js` and `<script src="firebase-config.js?v=20261209c"></script>` before `bundle.js` in `index.html`.
   - Remove the manual Firebase Config card from `renderSettingsView()` and update `renderStudentAuthView()` copy when Cloud Sync is active; add optional Cloud Sync status + `"Sync Now"` button.
2. **Builder #05 (`State, Quiz & Progression Builder`)**:
   - Update `FirebaseAuthAdapter` (`window.DADWORK_FIREBASE_CONFIG` validation, `sessionStorage` token storage, `refreshIdToken()`, single-flight `getValidIdToken()`).
   - Implement `FirestoreSyncClient` (REST codec, `< 200 KB` unit media guard, `families` + `units` + `attempts` sync) and wire into `signUpParent`, `signInParent`, `signInStudent`, `handleSaveStudentPins`, `confirmAndSavePendingUnit`, `renderQuizContainer` completion callback, `resetDefaults`, `signOut`, and `DadWorkApp` boot sync.
   - Extend `sanitizeErrorMessage()` to redact `idToken`, `refreshToken`, and `Bearer <token>` values.
3. **Builder #06 (`Docs & Release Builder`)**:
   - Add `firestore.rules` at repo root and update `Docs/04-User-Docs/` with Firebase Console deployment instructions.
4. **Release Gate**:
   - Must pass Local Ollama QA (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`), independent Security Audits by Agent #07 (COPPA/PII & secret hygiene) and Agent #08 (XSS, token isolation, Firestore rules verification), and `dadwork-release-gate`.
