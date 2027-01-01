# ADR-007: Flexible 1–4 Student Profiles, High School Tier, PIN-Only Login & Interest-Driven Themes

- **Status**: Accepted (Ready for Build)
- **Date**: 2027-01-01
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md), [ADR-005-Cloud-Function-Student-Auth.md](./ADR-005-Cloud-Function-Student-Auth.md), [ADR-006-Practice-Area-Distribution-and-Handoff.md](./ADR-006-Practice-Area-Distribution-and-Handoff.md)
- **Implements**: [P1-Create-Student-and-Themes-Spec.md](../01-Product/P1-Create-Student-and-Themes-Spec.md)
- **Applies To**: `functions/index.js`, `firestore.rules`, `bundle.js`, `index.html` (cache-bust `?v=` bump only), `styles.css` (optional polish)

---

## 1. Context

Through [ADR-006](./ADR-006-Practice-Area-Distribution-and-Handoff.md), DadWork hardcoded exactly two student profiles (`student_es` and `student_ms`) across Firestore rules, `verifyStudentPin`, `bundle.js` auth flows, `STUDENTS`, AI prompts, and the Student Login screen (which displayed profile radio cards pre-login). This prevented families with 1, 3, or 4 children or high schoolers from onboarding cleanly, leaked fixed profile slots before authentication, and kept nicknames strictly local-only rather than synced across devices.

ADR-007 replaces the fixed 2-slot model with:
1. A **1–4 dynamic student profile map** in `families/{familyCode}.students` with backward compatibility for legacy IDs.
2. **PIN-only Student Login** (`Family Code + 4-digit PIN`) backed by a constant-time scan across all family slots inside `verifyStudentPin`.
3. A **CEL-valid `firestore.rules` schema** (explicitly avoiding unsupported loops/lambdas) that stays backward compatible during rollout.
4. A **2-step Parent Signup + "Create Student" wizard**, **High School tier** (`LEVEL_TEMPLATES`), **3-profile `DAD-2026` demo**, and **interest-driven (zero-nickname) AI prompts**.

---

## 2. Dynamic 1–4 Student Data Model (`families/{familyCode}`)

### 2.1 Student ID Format & Legacy Compatibility

```js
const STUDENT_ID_RE = /^(student_es|student_ms|student_hs|stu_[a-z0-9]{4,16})$/;
const MIN_STUDENTS_PER_FAMILY = 1;
const MAX_STUDENTS_PER_FAMILY = 4;
```

- **Baseline IDs**: keeps legacy `'student_es'` and `'student_ms'` unchanged so existing families and Firestore `units` documents require zero migration.
- **Dynamic IDs**: new students created via the wizard receive `'stu_' + 8 lowercase alphanumeric chars` generated with `crypto.getRandomValues()` + rejection sampling over `abcdefghijklmnopqrstuvwxyz0123456789` (zero modulo bias, matches `^stu_[a-z0-9]{4,16}$`).
- **`student_hs` reconciliation**: the baseline pattern `/^(student_es|student_ms|stu_[a-z0-9]{4,16})$/` would reject `'student_hs'` used by the 3-profile `DAD-2026` demo. Including `student_hs` in `STUDENT_ID_RE`, `functions/index.js`, and `firestore.rules` keeps local demo, imports/exports, and cloud schemas consistent with zero surprises.
- **`normalizeStudentId(id, fallback = 'student_es')`**: must return `id` verbatim whenever `STUDENT_ID_RE.test(id)` passes (do **not** coerce `stu_*` or `student_hs` back to `'student_es'`).

### 2.2 `families/{familyCode}.students` Schema

Each family document holds **1 to 4 entries** in `students`:

```json
{
  "ownerUid": "<firebase-uid>",
  "familyCode": "DAD-7K9P2M",
  "salt": "<32-char-hex>",
  "emailMasked": "p***@example.com",
  "students": {
    "stu_k7m2p9x4": {
      "pinHash": "<64-char-lowercase-sha256-hex>",
      "gradeBand": "High School",
      "level": "high",
      "nickname": "Rocket",
      "avatarEmoji": "🚀",
      "interests": ["Robotics", "Soccer", "Anime"]
    }
  },
  "createdAt": "2027-01-01T18:00:00.000Z",
  "updatedAt": "2027-01-01T18:00:00.000Z"
}
```

| Field | Type & Constraints | Required | Cloud Synced | Sent to Gemini AI |
|---|---|---|---|---|
| `pinHash` | lowercase 64-char hex (`sha256(salt + ":" + pin)`) | Yes | Yes | **Never** |
| `gradeBand` | string `<= 40` (`'Elementary School' \| 'Middle School' \| 'High School'`) | Legacy: optional; New: yes | Yes | Yes (band only) |
| `level` | enum `'elementary' \| 'middle' \| 'high'` | Optional (default from `gradeBand` / ID) | Yes | Yes |
| `nickname` | non-PII alias string `<= 24` chars (`sanitizePiiText`) | Optional (default from `level`) | Yes | **Never** |
| `avatarEmoji` | allowlisted emoji string `<= 16` UTF-8 units | Optional (default from `level`) | Yes | **Never** |
| `interests` | list of `0..5` unique non-PII strings, each `1..32` chars (`sanitizePiiText`) | Optional (UI encourages 3–5) | Yes | **Yes** (sanitized tags only) |

> [!NOTE]
> **Cross-Device Nickname & PII Policy Reconciliation ([`security-pii.md`](../../.agents/rules/security-pii.md) §1.3)**: Per [`P1-Create-Student-and-Themes-Spec.md`](../01-Product/P1-Create-Student-and-Themes-Spec.md), `nickname` is an optional **fun alias** (labeled *"Fun Nickname / Alias — never a full real name"*) stored **only** nested inside `families/{familyCode}.students.{sid}` (top-level `childName` remains forbidden by `firestore.rules`). It is returned exclusively to the authenticated parent or that student's own session, and is **never** sent to Gemini AI prompts, URL/share links, logs, or error modals.

**Allowlists (`bundle.js`)**:
- `AVATAR_EMOJI_ALLOWLIST`: `['🚀', '🏀', '🎨', '🎮', '📚', '🦊', '⚡', '🔬', '🦸‍♂️', '⚽', '🎵', '🧪']`.
- `POPULAR_INTEREST_CHIPS`: curated non-PII tags (e.g., `Marvel`, `Soccer`, `Basketball`, `Football`, `Fortnite`, `Rocket League`, `Roblox`, `Minecraft`, `Anime`, `Robotics`, `Coding`, `Sci-Fi`, `Music`, `Art`, `Science`, `Space`, `Reading`, `Dog Man`, `Minions`, `Peppa Pig`, `Chess`, `Baking`). Custom tags are allowed up to 5 total, stripped of `\r\n\t`, passed through `sanitizePiiText()`, deduplicated case-insensitively, and capped at 32 chars each.
- **Unique PIN invariant**: within one family, no two entries may share the same `pinHash` (enforced via `constantTimeEqual` in UI + `LocalDemoAuthProvider`).

---

## 3. `verifyStudentPin` Cloud Function (`functions/index.js`)

```mermaid
sequenceDiagram
  autonumber
  actor S as Student Device
  participant CF as verifyStudentPin (v2 HTTPS)
  participant FS as Firestore (Admin SDK)
  participant IAM as IAM signBlob

  S->>CF: POST { familyCode, pin }
  CF->>FS: tx authRateLimits/{familyCode} (5/15m) & ip_{hash} (20/15m)
  alt Locked out
    CF-->>S: 429 Too Many Requests (Retry-After)
  else Allowed
    CF->>FS: GET families/{familyCode}
    Note over CF: Compute sha256(salt + ":" + pin)<br/>Loop all 4 fixed slots (no early exit)<br/>timingSafeHexEqual() + matchCount === 1
    alt Missing doc, 0 matches, or >1 duplicate matches
      CF-->>S: 401 Invalid family code or PIN.
    else Unique match
      CF->>FS: Delete authRateLimits/{familyCode}; decrement ip bucket
      CF->>IAM: createCustomToken("stu:{code}:{matchedId}", claims)
      CF-->>S: 200 { customToken, familyCode, studentId, gradeBand, level, nickname, avatarEmoji, interests }
    end
  end
```

### 3.1 Request & Validation Contract
- **Method**: `POST` only (`405` otherwise); retain `cors` allowlist, `Cache-Control: no-store`, `Vary: Origin`, and `RESERVED_DEMO_CODES = new Set(['DAD-2026'])`.
- **Request JSON**: `{ "familyCode": "DAD-7K9P2M", "pin": "3841" }`.
  - **`studentId` is no longer required.** If a legacy client includes `studentId`, ignore it silently rather than failing `400` so the Cloud Function can be deployed before the client.
  - Validate `familyCode` matches `/^DAD-[A-Z0-9]{4,8}$/` and `pin` matches `/^\d{4}$/`; else HTTP `400` `{ "error": "Enter a valid Family Code and 4-digit PIN." }`.

### 3.2 Rate Limiting (`authRateLimits/{limitId}`)
- `codeBucketRef = db.collection('authRateLimits').doc(familyCode)` — **5 failures / 15 min → 15 min lockout** (changed from `${familyCode}_${studentId}` because `studentId` is unknown pre-login).
- `ipBucketRef = db.collection('authRateLimits').doc('ip_' + getClientIpHash(req))` — **20 failures / 15 min → 15 min lockout** (unchanged; raw IP never stored/logged).
- Keep `reserveAttemptSlot()` and `releaseSuccessSlot()` transaction semantics. Deleting `codeBucketRef` on a valid sibling login prevents ordinary family typos from causing chronic lockout while capping guessing at 5 attempts / 15 min per family code.

### 3.3 Constant-Time Scan Across All 1–4 Slots
To prevent timing leaks regarding **which** slot matched or **how many** students exist in a family:
1. Always hash with `const salt = (famData && typeof famData.salt === 'string' && famData.salt) ? famData.salt : '0'.repeat(32);` so missing families still perform SHA-256 work.
2. Extract `const entries = famData && famData.students && typeof famData.students === 'object' ? Object.entries(famData.students).filter(([sid, v]) => STUDENT_ID_RE.test(sid) && v && typeof v === 'object').slice(0, MAX_STUDENTS) : [];` (where `MAX_STUDENTS = 4`).
3. Loop `for (let i = 0; i < MAX_STUDENTS; i++)` with **no `break` / no early return**:
   - Read `entries[i]` or fall back to `[null, null]` with a constant 64-char `DUMMY_HASH_HEX = '0'.repeat(64)`.
   - Call `const hit = timingSafeHexEqual(candidateHex, actualHex);` on every iteration.
   - Only when `hasValidEntry && hit`, increment `matchCount` and record `matchedStudentId` and `matchedEntry`.
4. Accept **only** when `matchCount === 1 && matchedStudentId`. If `matchCount === 0` or `matchCount > 1` (defensive guard against tampered duplicate PINs), return generic HTTP `401` `{ "error": "Invalid family code or PIN." }`.

### 3.4 Custom Token & Scoped Response (`200 OK`)
- Mint token: `admin.auth().createCustomToken(\`stu:${familyCode}:${matchedStudentId}\`, { familyCode, role: 'student', studentId: matchedStudentId })`.
- Normalize returned profile metadata server-side (derive `level` from `matchedEntry.level`, falling back to `gradeBand` or ID suffix `'student_ms'` → `'middle'`, `'student_hs'` → `'high'`, else `'elementary'`; cap `nickname <= 24`, `avatarEmoji <= 16`, `interests` up to 5 strings `<= 32`).
- Response payload (strict allowlist):
  ```json
  {
    "customToken": "<signed-jwt>",
    "familyCode": "DAD-7K9P2M",
    "studentId": "stu_k7m2p9x4",
    "gradeBand": "High School",
    "level": "high",
    "nickname": "Rocket",
    "avatarEmoji": "🚀",
    "interests": ["Robotics", "Soccer", "Anime"]
  }
  ```
- **Never return**: `salt`, `pinHash`, `ownerUid`, `emailMasked`, or sibling entries.
- **Never log**: `pin`, `customToken`, `salt`, `pinHash`, `nickname`, `interests`, or raw IP.

---

## 4. `firestore.rules` Updates & CEL Constraints

> [!WARNING]
> **Firestore Rules CEL Constraint**: Cloud Firestore Security Rules (`rules_version = '2'`) do **NOT** support loops, lambdas, `.forEach()`, `.map()`, `.filter()`, or `.all()` on map values or lists. Writing any of those causes `firebase deploy --only firestore:rules` to fail compilation. Because `students` is strictly bounded to **1–4 entries** and `interests` is bounded to **0–5 strings**, we unroll index checks `0..3` and `0..4` using short-circuit `||` (`list.size() <= idx || (...)`) so the rules are 100% CEL-valid, constant-depth (depth 5 < max 10), and verify **every** dynamic key and entry value.

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function isSignedIn() {
      return request.auth != null;
    }

    function isValidStudentId(sid) {
      // Backward compatible with legacy IDs + demo student_hs + dynamic stu_<4-16 lowercase alnum>
      return sid is string
        && sid.matches('^(student_es|student_ms|student_hs|stu_[a-z0-9]{4,16})$');
    }

    function familyPath(familyCode) {
      return /databases/$(database)/documents/families/$(familyCode);
    }

    function isParentSession() {
      return isSignedIn()
        && request.auth.token.get('role', '') != 'student';
    }

    function isFamilyOwner(familyCode) {
      return isParentSession()
        && exists(familyPath(familyCode))
        && get(familyPath(familyCode)).data.ownerUid == request.auth.uid;
    }

    function isStudentOf(familyCode, studentId) {
      // Works seamlessly for both legacy IDs and dynamic stu_* IDs from verifyStudentPin claims
      return isSignedIn()
        && request.auth.token.get('role', '') == 'student'
        && request.auth.token.get('familyCode', '') == familyCode
        && request.auth.token.get('studentId', '') == studentId;
    }

    function isValidInterestAtIndex(list, idx) {
      return list.size() <= idx
        || (list[idx] is string && list[idx].size() > 0 && list[idx].size() <= 32);
    }

    function isValidInterestsList(list) {
      return list is list
        && list.size() <= 5
        && isValidInterestAtIndex(list, 0)
        && isValidInterestAtIndex(list, 1)
        && isValidInterestAtIndex(list, 2)
        && isValidInterestAtIndex(list, 3)
        && isValidInterestAtIndex(list, 4);
    }

    function isValidStudentEntry(entry) {
      return entry is map
        && entry.keys().hasOnly(['pinHash', 'gradeBand', 'level', 'nickname', 'avatarEmoji', 'interests'])
        && entry.pinHash is string && entry.pinHash.matches('^[0-9a-f]{64}$')
        && (!('gradeBand' in entry) || (entry.gradeBand is string && entry.gradeBand.size() <= 40))
        && (!('level' in entry) || entry.level in ['elementary', 'middle', 'high'])
        && (!('nickname' in entry) || (entry.nickname is string && entry.nickname.size() <= 24))
        && (!('avatarEmoji' in entry) || (entry.avatarEmoji is string && entry.avatarEmoji.size() <= 16))
        && (!('interests' in entry) || isValidInterestsList(entry.interests));
    }

    function isValidStudentAtIndex(students, keys, idx) {
      return keys.size() <= idx
        || (isValidStudentId(keys[idx]) && isValidStudentEntry(students[keys[idx]]));
    }

    function isValidStudentsMap(students) {
      return students is map
        && students.size() >= 1
        && students.size() <= 4
        && isValidStudentAtIndex(students, students.keys(), 0)
        && isValidStudentAtIndex(students, students.keys(), 1)
        && isValidStudentAtIndex(students, students.keys(), 2)
        && isValidStudentAtIndex(students, students.keys(), 3);
    }

    match /families/{familyCode} {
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
        allow read: if isFamilyOwner(familyCode)
          || isStudentOf(familyCode, resource.data.studentId);

        allow create: if isFamilyOwner(familyCode)
          && isValidStudentId(request.resource.data.studentId)
          && request.resource.data.id == unitId;

        allow delete: if isFamilyOwner(familyCode);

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

    match /authRateLimits/{limitId} {
      allow read, write: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

**Rules notes**:
- `isStudentOf(familyCode, resource.data.studentId)` works unchanged for dynamic `stu_*` IDs because `verifyStudentPin` places the matched `studentId` into the signed token claim.
- Optional new fields (`level`, `nickname`, `avatarEmoji`, `interests`) allow legacy 2-student documents (`{ pinHash, gradeBand }`) to remain valid on update until migrated via Parent Settings.
- Always use `entry.pinHash` as required on writes; `families/{familyCode}.students.size() >= 1` requires the client to defer `createFamily()` until Student #1 is submitted in Step 2 (see §5.1).

---

## 5. Client Onboarding, High School Tier, `DAD-2026` & AI Integration (`bundle.js`)

### 5.1 2-Step Parent Signup + "Create Student" Wizard
- **Step 1 (`renderParentAuthView()` Signup Tab, `bundle.js:5417`)**:
  - Collect **only**: Parent Email, Password (8+ chars), and 18+ Guardian Confirmation checkbox. Remove the hardcoded ES/MS nickname+PIN rows from Step 1.
  - On submit: authenticate parent (`FirebaseAuthAdapter.signUpParent` or create pending local parent state), generate `DAD-XXXXXX` + `salt` in memory (keep pending draft state in memory/`sessionStorage` — **never** write plaintext PINs to `localStorage`), and navigate to the new `'create-student'` onboarding view.
  - **Defer `FirestoreSyncClient.createFamily()` until Student #1 is added** so `students.size() >= 1` always satisfies `firestore.rules`. If a Firebase parent signs in via `signInParent()` and has zero `remoteFamily` doc, route them directly to `'create-student'` instead of silently auto-creating hardcoded `student_es`/`student_ms` (`1111`/`2222`).
- **Step 2 (`renderCreateStudentView()`, also reused as Add/Edit Student modal in Parent Settings)**:
  - Banner displays the generated `DAD-XXXXXX` Family Code and current count (`X / 4 students`).
  - Form fields:
    - **Nickname / Alias** (`maxlength="24"`, labeled *"Fun Nickname / Alias — never a full real name"*).
    - **Avatar Emoji** picker (buttons from `AVATAR_EMOJI_ALLOWLIST`, `data-action` — no inline `onclick`).
    - **School Level** selector: `'elementary'` (*Elementary School*), `'middle'` (*Middle School*), `'high'` (*High School*).
    - **Interests (3–5 tags)**: quick-tap chips from `POPULAR_INTEREST_CHIPS` + custom tag input (`maxlength="32"`, sanitized via `sanitizePiiText()`, newline-stripped, deduplicated case-insensitively). Enforce 3–5 in the wizard UI; schema accepts 0–5 for legacy compatibility.
    - **Unique 4-Digit PIN**: auto-suggest a random 4-digit PIN that does not collide with existing siblings' `pinHash`; allow editing with live uniqueness validation.
  - Actions: **"+ Add Another Student"** (shown while `count < 4`) and **"Finish & Go to Dashboard"** (enabled once `count >= 1`).

### 5.2 Privacy-First Student Login (`renderStudentAuthView()`, `bundle.js:5510`)
- **Remove** the `Select Your Profile` radio cards completely — expose **zero** student names, avatars, or counts before login.
- Render **only** `#student-login-code` (`Family Code`, placeholder `e.g. DAD-7K9P2M`) and `#student-login-pin` (`4-Digit PIN`, `inputmode="numeric"`, `maxlength="4"`).
- `FirebaseAuthAdapter.signInStudentWithCloudFunction({ familyCode, pin })` (`bundle.js:436`): POST `{ familyCode, pin }` (no `studentId`). Store returned profile metadata (`{ gradeBand, level, nickname, avatarEmoji, interests }`) inside `dadwork_auth_session_v1.studentProfile` — **never** cache `salt`, `pinHash`, or sibling profiles.
- `LocalDemoAuthProvider.signInStudent({ familyCode, pin })` (`bundle.js:1075`): perform constant-time `constantTimeEqual` scan across all entries in `localFamily.students` (padded to 4, no early break, require `matchCount === 1`).
- Ensure `DadWorkAuth.getSession()` (`bundle.js:1239`) preserves sanitized `studentProfile` and keeps `normalizeStudentId()` passing dynamic `stu_*` and `student_hs` IDs (also update `bundle.js:4419` student restore check and `bundle.js:1350,1390` handoff unlock fallback).

### 5.3 Parent Settings Management (`renderSettingsView()`, `bundle.js:6950`)
- Replace the fixed ES/MS PIN and local-name cards with a single **Family Students (X / 4)** card listing every profile (`avatarEmoji`, `escapeHtml(nickname)`, `gradeBand`, interest chip previews) with parent-only delegated buttons:
  - **Add Student** (opens wizard modal while `count < 4`).
  - **Edit Student** (edits `nickname`, `avatarEmoji`, `level`/`gradeBand`, `interests`, or optional new unique 4-digit PIN; **`studentId` is immutable** so linked `units` remain attached).
  - **Remove Student** (disabled when `count === 1`; opens in-app confirmation modal warning that login for this student is revoked and prompting cleanup/deletion of that student's `units`).
- Every write calls `LocalDemoAuthProvider` uniqueness check (via `constantTimeEqual` against sibling `pinHash` values), saves `family`, and in Firebase mode calls `FirestoreSyncClient.updateFamilyStudents(familyCode, family.students, idToken)`.
- Update header switcher (`renderHeader()`, `bundle.js:5106`) and hardcoded binary avatar checks (`bundle.js:3596, 4101, 4143, 5144`) to render dynamically from `app.getStudentsList()` / `student.theme.avatarEmoji` (including `Hand Device to Student` targeting any of the 1–4 profiles).

### 5.4 `LEVEL_TEMPLATES` & High School Tier
Define `LEVEL_TEMPLATES = { elementary, middle, high }` as the canonical styling/voice source; keep `STUDENTS` as a fallback lookup built from `LEVEL_TEMPLATES`:
- **`elementary`** (`'Elementary School'`, default `🦸‍♂️`): warm amber/orange palette; playful goofy dad voice (Minions, Dog Man, Roblox energy).
- **`middle`** (`'Middle School'`, default `⚡`): blue/indigo palette; sarcastic-affectionate sports & gaming coach dad.
- **`high`** (`'High School'`, default `🚀`): sleek slate/emerald or violet/indigo academic palette; mature AP/honors-friendly mentor dad/coach — concise, analytical, dry humor, college/exam-prep framing, zero childish slang.

`app.getStudent(studentId)` merges `LEVEL_TEMPLATES[level]` with the live profile (`nickname`, `avatarEmoji`, `interests`, `gradeBand`) from `family.students` (parent/local) or `session.studentProfile` (Firebase student mode).

### 5.5 `DAD-2026` 1-Click Demo (3 Profiles + High School Unit)
Update `createTestFamilyAccounts()` (`bundle.js:1175`) and `INITIAL_UNITS` (`bundle.js:1757`):
- `student_es` — PIN `1111`, `level: 'elementary'`, nickname `'Elementary Test'`, `avatarEmoji: '🦸‍♂️'`, `interests: ['Dog Man', 'Minions', 'Roblox', 'Peppa Pig']`
- `student_ms` — PIN `2222`, `level: 'middle'`, nickname `'Middle School Test'`, `avatarEmoji: '⚡'`, `interests: ['Marvel', 'Soccer', 'Fortnite', 'Rocket League']`
- `student_hs` — PIN `3333`, `level: 'high'`, nickname `'High School Test'`, `avatarEmoji: '🚀'`, `interests: ['Robotics', 'Basketball', 'Anime', 'Sci-Fi']`
- Add **1 High School starter unit** to `INITIAL_UNITS` (e.g., `id: 'unit_hs_science_1'` or `'unit_hs_math_1'`, `studentId: 'student_hs'`, `gradeLevel: 'High School'`, `status: 'published'`).
- Update `handleCreateTestAccounts()` alert copy (`bundle.js:5657`) to show all 3 PINs (`1111` / `2222` / `3333`). Keep `DAD-2026` strictly local-only (`RESERVED_DEMO_CODES`).

### 5.6 Interest-Driven Gemini Prompts & Smart Fallbacks
- **`analyzeWorksheetPacket(pages, preferredStudent)` (`bundle.js:2520`)**:
  - Resolve the active student object `{ id, level, gradeBand, interests }`.
  - Sanitize interest tags before prompt insertion:
    ```js
    const safeInterests = (Array.isArray(student.interests) ? student.interests : [])
      .slice(0, 5)
      .map(t => sanitizePiiText(String(t || '')).replace(/[\r\n\t`"]/g, ' ').trim().slice(0, 32))
      .filter(Boolean);
    ```
  - Pass `student.id`, `student.gradeBand`, `student.level`, and `JSON.stringify(safeInterests)` inside a clearly delimited prompt section as non-instructional theme hints. **Never include `student.nickname`**, emails, school/teacher names, or sibling profiles.
  - Instruct Gemini to keep `"studentId": "${normStudentId}"` (remove the old instruction allowing cross-reassignment between only `student_es` and `student_ms`).
  - Tailor tone guidance to `'elementary'`, `'middle'`, or `'high'`.
  - Validate returned JSON with `sanitizeUnitObject(parsed, normStudentId, true)`.
- **`simulateMultiPageAnalysis()` (`bundle.js:2650`) & `buildSmartStudyUnit()` (`bundle.js:3079`)**:
  - Add `'high'` tier branches (AP/honors-appropriate vocabulary, analytical key rules, mentor-dad examples) alongside `'elementary'` and `'middle'`.
  - Weave 1–2 sanitized `student.interests` tags cleanly into generated `summary` / `dadExample` (and always render through `escapeHtml()`).

---

## 6. Security Checklist, Rollout Order & Verification Gate

### 6.1 Rollout Order (Zero Breaking Regression)
1. **Step 1 — Cloud Function**: Deploy `verifyStudentPin` (`firebase deploy --only functions:verifyStudentPin`). Backward compatible with legacy clients sending `{ familyCode, studentId, pin }` (ignores optional `studentId`) and handles both legacy 2-slot and new 1–4 dynamic-slot docs.
2. **Step 2 — Firestore Rules**: Deploy `firestore.rules` (`firebase deploy --only firestore:rules`). Compile-verify first (dry-run / Rules Simulator / emulator); backward compatible with existing `student_es`/`student_ms` documents containing only `{ pinHash, gradeBand }`.
3. **Step 3 — Client Preview & Release**: Serve locally on `http://localhost:8080` for review, pass Local Ollama QA (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`) + Security Audits (Agent #07 PII/nickname/prompt hygiene & Agent #08 CEL rules/XSS/timing/rate-limit checks), bump `?v=` on `bundle.js` in `index.html`, then deploy.

### 6.2 Security & Smoke Test Matrix
- **XSS**: `<script>` / event-handler payloads inside `nickname`, custom `interests` tags, and AI-returned units are escaped via `escapeHtml()` everywhere (chips, wizard, header switcher, Settings, study views, modals); zero inline `onclick`.
- **Prompt injection / PII**: custom `interests` cannot contain newlines/quotes or PII (`sanitizePiiText`), and `nickname` is never present in the Gemini `fetch` request body (verify via DevTools / unit test).
- **Auth isolation**:
  - `verifyStudentPin` returns `400` on missing/malformed `familyCode`/`pin`, `401` on unknown code, wrong PIN, `DAD-2026`, or duplicate PIN match, and `429` after 5 failures / 15m per `familyCode` (or 20 / 15m per hashed IP).
  - `verifyStudentPin` `200` response contains only the 8 allowlisted fields — zero `salt`, `pinHash`, `ownerUid`, `emailMasked`, or sibling records.
  - Student token can read/update-attempts **only** for its own dynamic `studentId` (`stu_*`) units; cross-sibling reads return `PERMISSION_DENIED`.
- **Offline / Demo**: `DAD-2026` logs in locally with `1111` (`student_es`), `2222` (`student_ms`), and `3333` (`student_hs`) with zero cloud calls.
