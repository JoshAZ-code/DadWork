# ADR-005: Cloud Function Student PIN Auth, Higher-Entropy Codes & Unit Management UI

- **Status**: Accepted (Ready for Build)
- **Date**: 2026-12-30
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md), [ADR-004-Firestore-Sync-and-Security-Rules.md](./ADR-004-Firestore-Sync-and-Security-Rules.md)
- **Implements**: [Phase-5-Cloud-Auth-and-Unit-Management-Spec.md](../01-Product/Phase-5-Cloud-Auth-and-Unit-Management-Spec.md)
- **Applies To**: `functions/index.js`, `functions/package.json`, `firebase.json`, `.gitignore`, `firestore.rules`, `index.html`, `bundle.js`

---

## 1. Context

In Phase 4 ([ADR-004](./ADR-004-Firestore-Sync-and-Security-Rules.md)), student device pairing relied on unauthenticated Firestore reads (`allow get: if true` on `families/{familyCode}`) and unauthenticated `units` reads/`attempts` updates (`exists(familyPath(familyCode))`), using 4-character pairing codes (`DAD-XXXX`, `32^4 ≈ 1.05M` combinations). Additionally, parents lacked an in-app UI to edit unit metadata or delete individual units.

Phase 5 closes those gaps by:
1. Moving student PIN verification into a Firebase Cloud Function (`verifyStudentPin`) that mints scoped Firebase Custom Tokens (`{ familyCode, role: 'student', studentId }`).
2. Tightening `firestore.rules` to enforce `request.auth != null` on **every** `families` and `units` operation and locking nested `students.{id}` fields.
3. Upgrading `generateFamilyCode()` to 6 characters (`DAD-XXXXXX`, `32^6 ≈ 1.07B` combinations) while staying backward compatible with `^DAD-[A-Z0-9]{4,8}$`.
4. Defining the parent-only Edit Unit modal and Delete Unit confirmation contracts in `bundle.js`.

---

## 2. Trust Boundary & Auth Architecture

```mermaid
sequenceDiagram
  autonumber
  actor S as Student Device (Browser)
  participant CF as verifyStudentPin (Cloud Functions v2)
  participant FS as Firestore (Admin SDK / REST)
  participant IAM as IAM signBlob
  participant Auth as Firebase Auth REST
  participant STS as securetoken.googleapis.com

  S->>CF: POST /verifyStudentPin { familyCode, studentId, pin }
  CF->>FS: Run tx on authRateLimits (code+student & IP hash)
  alt Locked out (5 fails / 15m or IP limit)
    CF-->>S: 429 Too Many Requests (Retry-After)
  else Allowed
    CF->>FS: GET families/{familyCode} (Admin SDK)
    Note over CF: sha256(salt + ":" + pin)<br/>crypto.timingSafeEqual()
    alt Invalid code or PIN
      CF->>FS: Increment failure count / lockUntil
      CF-->>S: 401 Invalid family code or PIN.
    else Valid PIN
      CF->>FS: Reset familyCode:studentId failure counter
      CF->>IAM: createCustomToken("stu:{code}:{sid}", claims)
      IAM-->>CF: Signed customToken
      CF-->>S: 200 { customToken, familyCode, studentId, gradeBand }
      S->>Auth: POST accounts:signInWithCustomToken
      Auth-->>S: { idToken, refreshToken, expiresIn, localId }
      Note over S: Save tokens in sessionStorage;<br/>AuthSession in dadwork_auth_session_v1
      S->>FS: POST units:runQuery (Bearer idToken, studentId == sid)
      FS-->>S: Own-profile units only
      S->>FS: PATCH units/{unitId}?updateMask=attempts,updatedAt (Bearer idToken)
      Note over S: On expiry
      S->>STS: POST /v1/token (grant_type=refresh_token)
      STS-->>S: Fresh id_token + refresh_token
    end
  end
```

---

## 3. Firebase Cloud Function (`functions/` & `firebase.json`)

### 3.1 Runtime, Hosting & File Layout

- **`firebase.json`** (repo root):
  - `firestore.rules`: `"firestore.rules"`
  - `functions`: `[{ "source": "functions", "codebase": "default", "runtime": "nodejs20", "ignore": ["node_modules", ".git", "firebase-debug.log", "*.local"] }]`
- **`functions/package.json`**:
  - `"engines": { "node": "20" }` (Node.js 20+ supported on Firebase Functions v2).
  - Dependencies: `firebase-admin` (`^12.x` or `^13.x`), `firebase-functions` (`^6.x`). Zero unnecessary HTTP/validation bloat.
- **`.gitignore` additions**: ignore `functions/node_modules/`, `*firebase-adminsdk*.json`, `*-service-account*.json`, `.env`, `.env.*`.
- **Transport choice (`onRequest` HTTPS, NOT `httpsCallable`)**:
  - Use `onRequest` from `firebase-functions/v2/https` so `bundle.js` invokes `verifyStudentPin` via native `fetch()` with **no Firebase JS SDK scripts** added to `index.html`, keeping `script-src` minimal.
- **Function options**:
  - `region: 'us-central1'`
  - `invoker: 'public'` (required on Cloud Run / Functions v2 so unauthenticated student browsers can reach the login endpoint)
  - `maxInstances: 10`, `memory: '256MiB'`, `timeoutSeconds: 15`
  - `cors`: strict allowlist:
    ```js
    cors: [
      'https://joshaz-code.github.io',
      /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/
    ]
    ```
  - Always send `Cache-Control: no-store` and `Vary: Origin` on responses. (Note: CORS is a browser boundary, not an auth control; server-side validation, constant-time compare, and rate limiting enforce security against non-browser clients.)

### 3.2 `verifyStudentPin` Request / Response Contract

- **Method**: `POST` only (after CORS middleware handles `OPTIONS`; return `405` for other methods). Reject non-JSON or bodies missing required fields with `400`.
- **Request JSON**:
  ```json
  { "familyCode": "DAD-7K9P2M", "studentId": "student_es", "pin": "1111" }
  ```
- **Input validation** (trim + uppercase `familyCode`, trim `studentId` and `pin`):
  - `familyCode`: must match `/^DAD-[A-Z0-9]{4,8}$/`
  - `studentId`: must be strictly `'student_es'` or `'student_ms'`
  - `pin`: must match `/^\d{4}$/`
  - On failure: HTTP `400` `{ "error": "Enter a valid Family Code, student profile, and 4-digit PIN." }`
- **Lookup & Constant-Time Verification**:
  1. Fetch `db.collection('families').doc(familyCode).get()` via Firebase Admin SDK.
  2. Compute `expectedHex = students[studentId]?.pinHash` and `actualHex = crypto.createHash('sha256').update(`${salt}:${pin}`, 'utf8').digest('hex')`.
  3. Compare as UTF-8 `Buffer`s (or hex `Buffer`s) verifying equal `byteLength` **before** calling `crypto.timingSafeEqual(aBuf, bBuf)`.
  4. On missing family doc, missing student entry, missing `salt`/`pinHash`, or mismatch: record brute-force failure and return generic HTTP `401` `{ "error": "Invalid family code or PIN." }` (never distinguish unknown code vs. wrong PIN to prevent code enumeration).
- **Custom Token Minting**:
  - `uid = ` `` `stu:${familyCode}:${studentId}` ``
  - Claims: `{ familyCode, role: 'student', studentId }`
  - `const customToken = await admin.auth().createCustomToken(uid, { familyCode, role: 'student', studentId });`
  - **IAM signing requirement (Zero Committed Keys)**: On Firebase **Blaze** / Cloud Run, `createCustomToken` signs JWTs via IAM Credentials API (`iam.serviceAccounts.signBlob`). Enable `iamcredentials.googleapis.com` and grant the function's runtime service account `roles/iam.serviceAccountTokenCreator` on itself. **Never** download, store, or commit a service account JSON private key.
- **Success Response (`200 OK`)**:
  ```json
  {
    "customToken": "<signed-jwt>",
    "familyCode": "DAD-7K9P2M",
    "studentId": "student_es",
    "gradeBand": "Elementary School"
  }
  ```
  - **Zero extra fields**: never return `salt`, `pinHash`, `ownerUid`, `emailMasked`, or sibling student records.
  - **Logging hygiene**: never log `pin`, `customToken`, `salt`, `pinHash`, or raw client IP.

### 3.3 Brute-Force Throttling (Firestore-Backed, Admin-SDK Only)

Use an Admin-SDK-only collection `authRateLimits/{limitId}` updated inside `db.runTransaction(...)` so lockouts survive cold starts and multi-instance scaling:

| Bucket Key (`limitId`) | Threshold | Lockout Duration | Purpose |
|---|---|---|---|
| `${familyCode}_${studentId}` | 5 consecutive failures | 15 minutes (`900000` ms) | Blocks PIN brute force against a known family code |
| `ip_${sha256(ipHashSalt + ':' + clientIp).slice(0, 24)}` | 20 failures within 15 min window | 15 minutes (`900000` ms) | Slows cross-family `DAD-XXXXXX` code spraying without storing raw IPs |

- Extract `clientIp` from the rightmost trusted hop or first `x-forwarded-for` entry / `req.ip` and immediately SHA-256 hash it (with optional env secret `IP_HASH_SALT` or project ID fallback); **never persist or log the raw IP**.
- Document fields: `{ count: number, windowStartMs: number, lockedUntilMs: number, expiresAt: Timestamp }` (configure Firestore TTL policy on `expiresAt` for automatic cleanup).
- When locked: respond HTTP `429` with `Retry-After: <secs>` header and `{ "error": "Too many failed attempts. Please wait <mins> minute(s) and try again.", "retryAfterSeconds": <secs> }`.
- On valid PIN: delete/reset `${familyCode}_${studentId}` inside the transaction (do not clear the IP bucket on single success).

---

## 4. Client Auth, Token Exchange & Higher-Entropy Codes (`index.html`, `bundle.js`)

### 4.1 CSP Update (`index.html`)

Add Cloud Functions v2 origins to `connect-src` in the `<meta http-equiv="Content-Security-Policy">` tag (keeping `script-src` unchanged):

```text
connect-src 'self' https://generativelanguage.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com https://*.cloudfunctions.net https://*.run.app;
```

Bump the `?v=` cache-busting query on `bundle.js` when deploying.

### 4.2 `FirebaseAuthAdapter` Extensions (`bundle.js`)

1. **Endpoint Resolution (`getVerifyStudentPinUrl()`)**:
   - Default: `https://us-central1-${encodeURIComponent(cfg.projectId)}.cloudfunctions.net/verifyStudentPin`.
   - Allow optional override via `window.DADWORK_FIREBASE_CONFIG.verifyStudentPinUrl` ONLY if it parses as `https://`, has no credentials/query/hash, and hostname matches `/\.(cloudfunctions\.net|run\.app)$/i`.
2. **Custom Token Exchange (`signInStudentWithCloudFunction({ familyCode, studentId, pin })`)**:
   - `POST` JSON `{ familyCode, studentId, pin }` to `getVerifyStudentPinUrl()` (`Content-Type: application/json`).
   - Surface server `429` / `401` / `400` messages through `sanitizeErrorMessage()`.
   - Exchange `data.customToken` at:
     ```text
     POST https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${encodeURIComponent(cfg.apiKey)}
     Body: { "token": data.customToken, "returnSecureToken": true }
     ```
   - Store `{ uid: authData.localId, idToken: authData.idToken, refreshToken: authData.refreshToken, expiresIn: authData.expiresIn }` in `sessionStorage['dadwork_firebase_tokens_v1']` via existing `saveTokens()`.
   - Refresh automatically via existing `FirebaseAuthAdapter.refreshIdToken()` (`securetoken.googleapis.com`) and single-flight `getValidIdToken()` — update expired-session error copy from `"Parent session expired..."` to role-neutral `"Session expired. Please sign in again."`.
3. **Fail-Closed Session & No Student Hash Caching**:
   - Update `DadWorkAuth.getSession()`: require `tokens?.refreshToken` in `sessionStorage['dadwork_firebase_tokens_v1']` whenever `provider === 'firebase'` (**both** `'parent'` and `'student'`), not just `'parent'`.
   - In Firebase mode, `signInStudent()` writes only non-secret `AuthSession` (`{ version: 1, role: 'student', studentId: normId, familyCode, provider: 'firebase', uid: localId, emailMasked: '', createdAt }`). It must **not** cache `salt` or `pinHash` on student devices (eliminating client-side offline PIN brute-force bypass). Already-synced units remain readable offline while the tab holds a valid session.
   - Extend `sanitizeErrorMessage()` to also redact `customToken` and `"pin"` JSON fields (`"(?:idToken|refreshToken|customToken|id_token|refresh_token|pin)"`).

### 4.3 `LocalDemoAuthProvider.signInStudent()` & `DAD-2026` Preservation

1. Check **1-click local demo** first: if `localFamily?.provider === 'local' && localFamily.familyCode === cleanCode` (e.g., `DAD-2026`), verify `sha256SaltedHex(localFamily.salt, cleanPin)` locally with `constantTimeEqual()` and **never** call Cloud Functions or Firestore.
2. Otherwise, if `FirebaseAuthAdapter.getConfig()` is present, call `signInStudentWithCloudFunction()`. Do **not** fall back to unauthenticated `FirestoreSyncClient.getFamily()` or cached `pinHash`.
3. Otherwise (no Firebase config), retain local-only lookup against `dadwork_family_account_v1`.

### 4.4 `FirestoreSyncClient` Authenticated-Only Transport

- `FirestoreSyncClient.request(path, options, idToken)`: **require** non-empty `idToken` and send `Authorization: Bearer ${idToken}`. Remove the unauthenticated `X-Goog-Api-Key` fallback so Firestore requests fail closed client-side as well as server-side.
- `fetchUnitsForStudent(familyCode, studentId, idToken)`: accept and pass `idToken` on `POST .../families/${familyCode}:runQuery` (`studentId == normId`), returning only sanitized units where `u.studentId === normId`.
- `syncUnitAttempts(familyCode, unit, idToken)`: require `idToken` for both `GET` and `PATCH`. In `bundle.js` quiz completion callback, call `FirebaseAuthAdapter.getValidIdToken()` for **both** `'parent'` and `'student'` roles (remove `role === 'parent' ? ... : Promise.resolve(null)`).
- `syncWithCloud()` student branch: pass `const idToken = await FirebaseAuthAdapter.getValidIdToken()` into `fetchUnitsForStudent(this.session.familyCode, normId, idToken)`.
- `getFamily(familyCode, idToken)`: only usable by authenticated parents (or remove if unused); student sign-in no longer calls it.

### 4.5 `generateFamilyCode()` Entropy Upgrade

- Change `const bytes = new Uint8Array(4);` to `const bytes = new Uint8Array(6);` in `generateFamilyCode()` (`bundle.js`).
- Retain the 32-character unambiguous alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (`256 % 32 === 0`, zero modulo bias).
- New codes yield `DAD-XXXXXX` (`32^6 = 1,073,741,824` combinations, 30 bits).
- Retain validation regex `^DAD-[A-Z0-9]{4,8}$` in `bundle.js`, `verifyStudentPin`, and `firestore.rules` for backward compatibility with existing `DAD-XXXX` families and `DAD-2026`. Update student login placeholder copy to `e.g. DAD-7K9P2M`.

---

## 5. Hardened `firestore.rules`

> [!WARNING]
> **Rollout Order (Zero Breaking Regression)**: Deploy `verifyStudentPin` AND publish the updated `index.html` + `bundle.js` **before** publishing these rules. Once active, unauthenticated client reads/writes fail closed with `PERMISSION_DENIED`.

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

    function isParentSession() {
      // Uses .get() so standard parent tokens without custom 'role' claim evaluate cleanly
      return isSignedIn()
        && request.auth.token.get('role', '') != 'student';
    }

    function isFamilyOwner(familyCode) {
      return isParentSession()
        && exists(familyPath(familyCode))
        && get(familyPath(familyCode)).data.ownerUid == request.auth.uid;
    }

    function isStudentOf(familyCode, studentId) {
      // Equivalent to token.role == 'student' && token.familyCode == familyCode && token.studentId == studentId
      // Uses .get() to avoid undefined-property evaluation errors on parent tokens
      return isSignedIn()
        && request.auth.token.get('role', '') == 'student'
        && request.auth.token.get('familyCode', '') == familyCode
        && request.auth.token.get('studentId', '') == studentId;
    }

    function isValidStudentEntry(entry) {
      return entry is map
        && entry.keys().hasOnly(['pinHash', 'gradeBand'])
        && (!('pinHash' in entry) || (entry.pinHash is string && entry.pinHash.matches('^[0-9a-f]{64}$')))
        && (!('gradeBand' in entry) || entry.gradeBand is string);
    }

    function isValidStudentsMap(students) {
      return students is map
        && students.keys().hasOnly(['student_es', 'student_ms'])
        && (!('student_es' in students) || isValidStudentEntry(students.student_es))
        && (!('student_ms' in students) || isValidStudentEntry(students.student_ms));
    }

    match /families/{familyCode} {
      // Zero unauthenticated access: only the owning parent can read/list their family record.
      // Students authenticate exclusively through the verifyStudentPin Cloud Function (Admin SDK).
      allow get, list: if isParentSession()
        && resource.data.ownerUid == request.auth.uid;

      allow create: if isParentSession()
        && familyCode.matches('^DAD-[A-Z0-9]{4,8}$')
        && request.resource.data.ownerUid == request.auth.uid
        && request.resource.data.familyCode == familyCode
        && request.resource.data.salt is string
        && isValidStudentsMap(request.resource.data.students)
        && !('email' in request.resource.data)
        && !('emailHash' in request.resource.data)
        && !('passwordHash' in request.resource.data)
        && !('childName' in request.resource.data);

      allow update: if isParentSession()
        && resource.data.ownerUid == request.auth.uid
        && request.resource.data.ownerUid == resource.data.ownerUid
        && request.resource.data.familyCode == resource.data.familyCode
        && isValidStudentsMap(request.resource.data.students)
        && !('email' in request.resource.data)
        && !('emailHash' in request.resource.data)
        && !('passwordHash' in request.resource.data)
        && !('childName' in request.resource.data);

      allow delete: if isParentSession()
        && resource.data.ownerUid == request.auth.uid;

      match /units/{unitId} {
        // Parent reads all family units; student reads strictly their own profile's units
        allow read: if isFamilyOwner(familyCode)
          || isStudentOf(familyCode, resource.data.studentId);

        allow create: if isFamilyOwner(familyCode)
          && isValidStudentId(request.resource.data.studentId)
          && request.resource.data.id == unitId;

        allow delete: if isFamilyOwner(familyCode);

        // Owner has full update; scoped student may ONLY append/merge 'attempts' & 'updatedAt'
        allow update: if (
          isFamilyOwner(familyCode)
          && isValidStudentId(request.resource.data.studentId)
          && request.resource.data.id == resource.data.id
        ) || (
          isStudentOf(familyCode, resource.data.studentId)
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['attempts', 'updatedAt'])
          && request.resource.data.attempts is list
          && request.resource.data.attempts.size() <= 50
          && (!('attempts' in resource.data) || request.resource.data.attempts.size() >= resource.data.attempts.size())
          && (!('updatedAt' in request.resource.data) || request.resource.data.updatedAt is string)
        );
      }
    }

    // Admin-SDK-only brute-force throttling state (zero client access)
    match /authRateLimits/{limitId} {
      allow read, write: if false;
    }

    // Fail closed on all other collections
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

### Rules Notes

1. **Query Compatibility**: `fetchUnitsForStudent` executes `where studentId == normId` on `families/{familyCode}/units`, which satisfies Firestore Rules' static analyzer against `isStudentOf(familyCode, resource.data.studentId)` (verify via Firebase Rules Simulator before cutover).
2. **50-Attempt Cap Edge Case**: When a student already has 50 attempts, `mergeAttempts()` trims to `.slice(-50)` so `request.resource.data.attempts.size()` stays `50 >= 50` (passes monotonic rule).
3. **No Family Existence Oracle**: `allow get` checks `resource.data.ownerUid == request.auth.uid`, so unauthenticated or non-owning callers receive `PERMISSION_DENIED` rather than `404` vs `200`.

---

## 6. Parent Edit / Delete Unit UI Contract (`bundle.js`)

### 6.1 Required `sanitizeUnitObject()` Schema Extension

`sanitizeUnitObject()` in `bundle.js` currently omits `gradeLevel` and would silently drop edits during `prepareUnitForFirestore()` and `mergeRemoteUnits()`. Extend its return object with:

```js
gradeLevel: sanitizePiiText(String(raw.gradeLevel || '')).trim().slice(0, 40),
```

(Default `''` for legacy units; UI displays `unit.gradeLevel || student.gradeLevel`.)

### 6.2 Access Control & Delegated Events

- Render Edit / Delete controls **only** when `this.session?.role === 'parent'` (hidden for students and unauthenticated `sample-study` previews).
- Enforce `if (this.session?.role !== 'parent') return;` inside **every** handler method as defense in depth.
- Use `data-action` attributes with `escapeHtml(unit.id)` (zero inline `onclick`):
  - `data-action="edit-unit" data-unit-id="${safeUnitId}"` — on **My Units** cards (`renderUnitsList()`) and **Study View** header (`renderStudyView()`).
  - `data-action="delete-unit" data-unit-id="${safeUnitId}"` — on **My Units** cards and **Study View** header.

### 6.3 Edit Unit Modal (`openEditUnitModal` / `saveEditedUnit`)

- **Editable fields**:
  - `title`: required `<input type="text" maxlength="140">`, trimmed + `sanitizePiiText()`. Reject blank titles inline.
  - `subject`: `<select>` using `['Math', 'Spelling', 'Vocabulary', 'Science', 'Social Studies', 'Reading', 'Writing', 'General Studies']` (preserve existing subject if custom, escaped via `escapeHtml()`).
  - `gradeLevel`: `<select>` or `<input type="text" maxlength="40">` (suggested options: `''` (Student default), `'K-2'`, `'Grades 3-5'`, `'Elementary School'`, `'Grades 6-8'`, `'Middle School'`, `'Grade 1'`–`'Grade 8'`).
- **Immutable fields** (must not be modified by the modal): `id`, `studentId`, `attempts`, `studyGuide`, `memorizationItems`, `quizQuestions`, `sourcePages`, `sourcePhotoUrl`, `diagramType`, `dateAdded`.
- **XSS safety**: escape all interpolated values (`escapeHtml()`) or assign `.value` / `.textContent` programmatically on modal open.
- **Persistence (`saveEditedUnit(unitId, { title, subject, gradeLevel })`)**:
  1. Verify `this.session?.role === 'parent'` and locate unit by `id`.
  2. Update `title`, `subject`, `gradeLevel`, `updatedAt = new Date().toISOString()`.
  3. Call `this.saveUnits()` and re-render current view; close modal.
  4. If `this.session.provider === 'firebase' && this.session.familyCode`, acquire `idToken = await FirebaseAuthAdapter.getValidIdToken()` and call `await FirestoreSyncClient.upsertUnit(this.session.familyCode, unit, idToken)`. On failure, show `sanitizeErrorMessage()` warning while retaining the local edit.

### 6.4 Delete Unit Flow (`deleteUnit(unitId)`)

1. Verify `this.session?.role === 'parent'` and locate unit by `id`.
2. **Confirmation step**: open an in-app confirmation modal (preferred on mobile; falls back gracefully from `window.confirm`) displaying the unit title via `textContent` (never raw `innerHTML`), with Cancel as default focus and a destructive **Delete Unit** button.
3. **Deletion order (prevents ghost resurrection on next sync)**:
   - If `this.session.provider === 'firebase' && this.session.familyCode`:
     - First call `const idToken = await FirebaseAuthAdapter.getValidIdToken(); await FirestoreSyncClient.deleteUnit(this.session.familyCode, unitId, idToken);`.
     - If offline or cloud call fails, surface sanitized error message and abort local removal so state stays consistent (parent can retry when back online).
   - Remove unit from `this.units`, clear `this.activeUnitId` if it matches `unitId`, call `this.saveUnits()`.
   - Note: if deleting the final unit, both remote and `this.units` become empty, so `syncWithCloud()` will not re-upload starter units.
4. Navigate to `'units'` if deleted from `'study'`, otherwise re-render `'units'`.

---

## 7. Builder Assignments & Verification Gate

1. **Agent #04 (`AI & Document Pipeline Builder`) / Cloud Backend**:
   - Create `firebase.json`, `functions/package.json`, `functions/index.js` (`verifyStudentPin`, CORS allowlist, `timingSafeEqual`, Firestore-backed `authRateLimits` transaction, `createCustomToken` with IAM signing, `Cache-Control: no-store`, zero PII/PIN logging).
   - Update `.gitignore` with `functions/node_modules/` and service-account/env globs.
2. **Agent #05 (`State, Quiz & Progression Builder`)**:
   - Upgrade `generateFamilyCode()` to 6 chars; extend `sanitizeErrorMessage()` and `sanitizeUnitObject()` (`gradeLevel`).
   - Update `FirebaseAuthAdapter` (`getVerifyStudentPinUrl`, `signInStudentWithCloudFunction`, role-neutral refresh error), `DadWorkAuth.getSession()` (fail closed for both roles), `LocalDemoAuthProvider.signInStudent()` (`DAD-2026` bypass + no remote `salt`/`pinHash` cache), `FirestoreSyncClient` (require `idToken` on all methods, pass student `idToken` in `fetchUnitsForStudent` & `syncUnitAttempts`), and `saveEditedUnit` / `deleteUnit`.
3. **Agent #03 (`Frontend & UI Builder`)**:
   - Update `index.html` CSP `connect-src` (`https://*.cloudfunctions.net https://*.run.app`) and bump `?v=` cache query.
   - Add parent-only Edit / Delete buttons (`data-action="edit-unit"`, `data-action="delete-unit"`), Edit Unit modal, and Delete confirmation modal; update student login placeholder to `e.g. DAD-7K9P2M`.
4. **Agent #06 (`Docs & Release Builder`)**:
   - Replace `firestore.rules` with Section 5 (only deploy **after** `verifyStudentPin` + updated client are live!).
   - Document Firebase Blaze / IAM `roles/iam.serviceAccountTokenCreator` / deployment commands / `authRateLimits` TTL policy and publish `Docs/03-Engineering-Logs/Phase-5-Feature-Summary.md`.
5. **Release Gate**:
   - Local Ollama QA (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`) PASS.
   - Independent Security Audits by Agent #07 (no PII/PIN/IP/secret leakage, `DAD-2026` isolation) and Agent #08 (CORS, `timingSafeEqual`, rate limits, `firestore.rules` Simulator tests, XSS sanitization in Edit/Delete modals, `idToken` enforcement).
   - Live smoke tests: `verifyStudentPin` (`200`/`401`/`429`), student `fetchUnitsForStudent` + sibling isolation, student `syncUnitAttempts`, parent `editUnit` + `deleteUnit`, `DAD-2026` offline demo, unauthenticated `GET /families/...` returns `PERMISSION_DENIED`.
