# ADR-003: Public Home Page MVP, Role-Scoped State Machine & Auth Adapter Contract

- **Status**: Accepted (Ready for Build)
- **Date**: 2026-12-10
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md), [ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md](./ADR-002-Phase2-Hardening-and-MultiTenant-Auth-Roadmap.md)
- **Implements**: [Phase-3-HomePage-MVP-Spec.md](../01-Product/Phase-3-HomePage-MVP-Spec.md)
- **Applies To**: `bundle.js`, `index.html`, `styles.css`, and `Docs/04-User-Docs/`

---

## 1. Context

Phase 2 hardening ([Phase-2-Hardening-Log.md](../03-Engineering-Logs/Phase-2-Hardening-Log.md)) eliminated hardcoded minor PII, added `escapeHtml()`, migrated interactive controls to delegated `data-action` handlers in `bundle.js`, enforced fail-closed EXIF stripping, and added CSP/SRI in `index.html`. However, `DadWorkApp` currently boots directly into `'dashboard'` with an unrestricted header exposing student switching, homework upload, data export, and Settings to any visitor.

Phase 3 introduces:
1. A **public EdTech Home Page (`home`)** as the unauthenticated default entry point, including an interactive **`Try Sample Unit`** preview (`INITIAL_UNITS` only).
2. **Dual authenticated entry points** (`parent` and `student`) with fail-closed view routing and controller-level authorization.
3. A unified **`AuthAdapter` contract** backed by **`LocalDemoAuthProvider`** (immediate GitHub Pages testing via salted SHA-256 Web Crypto) and **`FirebaseAuthAdapter`** (Firebase Auth + Firestore REST via user-configured public Web config).

---

## 2. View & Routing State Machine (Fail-Closed RBAC)

### 2.1 State & Transition Diagram

```mermaid
flowchart TD
  Boot["App Boot / checkForSharedUrlUnit()"] --> SessionCheck{"Valid Session in dadwork_auth_session_v1?"}

  SessionCheck -->|"No (Unauthenticated)"| Home["home (Default Landing)"]
  Home <-->|"Parent CTA"| PAuth["parent-auth (Login / Sign Up)"]
  Home <-->|"Student CTA"| SAuth["student-auth (Family Code + Profile + PIN)"]
  Home <-->|"Try Sample Unit"| Sample["sample-study / study (INITIAL_UNITS only)"]

  PAuth -->|"Parent Auth OK"| PGuard["Parent Session (role: parent)"]
  SAuth -->|"Student Auth OK"| SGuard["Student Session (role: student, studentId locked)"]

  SessionCheck -->|"role === 'parent'"| PGuard
  SessionCheck -->|"role === 'student'"| SGuard

  PGuard --> PDash["Allowed: dashboard, units, study, quiz, progression, upload, jokes, settings"]
  SGuard --> SDash["Allowed: dashboard, units, study, quiz, progression, jokes (own studentId only)"]

  PDash -->|"signOut()"| Home
  SDash -->|"signOut()"| Home
```

### 2.2 Role & View Authorization Matrix

All navigation MUST pass through a centralized `isViewAllowed(session, viewName, unitId)` guard inside `navigate()`, `renderCurrentView()`, and `init()`. UI buttons MUST be hidden per role **and** controller methods MUST fail closed.

| Session State | Default View | Allowed Views | Hard-Blocked Views & Actions |
|---|---|---|---|
| **Unauthenticated** (`session === null`) | `home` | `home`, `parent-auth`, `student-auth`, `sample-study`, `study` (**only** when `unitId` matches `INITIAL_UNITS`) | Blocked from `dashboard`, `units`, `quiz`, `progression`, `upload`, `jokes`, `settings`, `switchStudent`, `exportData`, `resetDefaults`, `copyUnitShareLink`, and any custom units in `dadwork_study_units_v1`. |
| **Parent** (`role: 'parent'`) | `dashboard` | `dashboard`, `units`, `study`, `quiz`, `progression`, `upload`, `jokes`, `settings` | Blocked from `parent-auth` and `student-auth` while signed in (redirect to `dashboard`). |
| **Student** (`role: 'student'`, `studentId: 'student_es' \| 'student_ms'`) | `dashboard` | `dashboard`, `units`, `study`, `quiz`, `progression`, `jokes` (strictly where `unit.studentId === session.studentId`) | **Hard-blocked** from `upload`, `settings`, `parent-auth`, `student-auth`, `switchStudent`, `set-upload-target-student`, `exportData`, `resetDefaults`, `copyUnitShareLink`, `saveApiKey`, `clearApiKey`, `saveProfileNames`, `startPacketAnalysis`, `confirmAndSavePendingUnit`, `openTopicAssistantModal`, and any sibling unit (`unit.studentId !== session.studentId`). |

### 2.3 Unauthenticated Sample Preview (`sample-study` / `study`) Rules

1. **Scope Lock**: Unauthenticated `sample-study` (or `navigate('study', unitId)` when unauthenticated) MUST verify `INITIAL_UNITS.some(u => u.id === unitId)`. If missing or unmatched, default to `INITIAL_UNITS[0]` (`unit_es_science_1`) or redirect to `home`.
2. **Zero Local PII / Zero Persistent Mutations**: Render sample previews using `DEFAULT_PROFILE_NAMES` (never `dadwork_profile_names`, `dadwork_gemini_api_key`, or user-created units from `dadwork_study_units_v1`). Display a non-intrusive `"Sample Preview"` banner with CTAs to `student-auth` / `parent-auth`.
3. **Quiz / Upload CTAs in Sample Preview**: Clicking `"Take Quiz"` or `"Add Homework Packet"` while unauthenticated prompts sign-in (`student-auth` or `parent-auth`) rather than writing attempts to `localStorage`.

### 2.4 Student Session Isolation & Deep-Link Handling (`checkForSharedUrlUnit()`)

1. **Identity Pinning**: Whenever `session?.role === 'student'`, `DadWorkApp` MUST overwrite `this.currentStudentId = normalizeStudentId(session.studentId)` on boot, inside `navigate()`, and inside `renderCurrentView()`.
2. **Method-Level Guards**:
   - `switchStudent()`, `exportData()`, `resetDefaults()`, `copyUnitShareLink()`, `saveApiKey()`, `clearApiKey()`, `saveProfileNames()`: return early (no-op) unless `session?.role === 'parent'`.
   - `openStudyUnit(unitId)`, `startQuiz(unitId)`, `viewUnitProgression(unitId)`, `getActiveUnit()`: verify `unit.studentId === this.currentStudentId` and (if unauthenticated) block completely.
3. **Shared URL Handling (`?unit=` & `#unit_data=`)**:
   - `?unit=<id>`: If `INITIAL_UNITS` contains `<id>`:
     - Unauthenticated -> opens `sample-study` / `study` in read-only sample mode.
     - Authenticated `student` -> opens `study` **only** if `found.studentId === session.studentId`; otherwise routes to `dashboard` with an escaped notice.
     - Authenticated `parent` -> switches `this.currentStudentId = found.studentId` and opens `study`.
   - `#unit_data=<base64>`:
     - Unauthenticated -> sanitize and hold in memory (`this._pendingSharedUnit`), clear hash via `history.replaceState`, and route to `student-auth` / `parent-auth` with a `"Sign in to open shared unit"` prompt (never write to `dadwork_study_units_v1` prior to auth).
     - Authenticated `student` -> import **only** if `sharedUnit.studentId === session.studentId`; reject sibling unit shares cleanly.
4. **`signOut()` Cleanup Contract**:
   - Clear `dadwork_auth_session_v1`, stop `this.activeQuizRunner`, clear `this.activeUnitId`, `this.packetPages`, `window._pendingNewUnit`, `this._pendingSharedUnit`, reset `this.selectedSubjectFilter = 'ALL'`, set `this.currentView = 'home'`, and re-render header + main.

### 2.5 Role-Aware Header Chrome (`renderHeader()`)

- **Unauthenticated**: Brand logo (`-> home`), `Try Sample`, `Student Login` (`-> student-auth`), `Parent Sign In` (`-> parent-auth`). Zero profile switchers, zero Upload/Settings links, zero local family nicknames.
- **Authenticated `parent`**: Full header (`switch-student`, `Add Homework Packet`, `Dashboard`, `Units`, `Dad Joke Locker`, `Settings`, `Parent` badge, `Sign Out`).
- **Authenticated `student`**: Locked student badge (`escapeHtml(student.name)` + grade band), `Dashboard`, `My Units`, `Dad Joke Locker`, `Sign Out`. Zero `switch-student`, zero `Add Homework Packet`, zero `Settings`.

---

## 3. Auth Adapter Contract (`AuthAdapter`)

### 3.1 Normalized Interface & Session Schema

`DadWorkApp` delegates all authentication operations to an `AuthAdapter` instance selected at boot (and refreshed when Firebase config changes in Settings).

```ts
interface AuthSession {
  version: 1;
  provider: 'demo' | 'firebase';
  uid: string;
  familyId: string;
  familyCode: string; // e.g. "DAD-4829"
  role: 'parent' | 'student';
  studentId: null | 'student_es' | 'student_ms';
  allowedStudentIds: Array<'student_es' | 'student_ms'>; // parent: both; student: [studentId]
  issuedAt: number;
  expiresAt: number;
}

interface AuthAdapter {
  getProviderName(): 'demo' | 'firebase';
  getSession(): AuthSession | null;
  signUpParent(input: { email: string; password: string; adultAttested: boolean }): Promise<AuthSession>;
  signInParent(input: { email: string; password: string }): Promise<AuthSession>;
  signInStudent(input: { familyCode: string; studentId: 'student_es' | 'student_ms'; pin: string }): Promise<AuthSession>;
  createTestFamilyAccounts(): Promise<{
    familyCode: string;
    parentEmail: string;
    parentPassword: string;
    pins: { student_es: string; student_ms: string };
  }>; // Demo provider only; throws on Firebase provider
  updateStudentPin(studentId: 'student_es' | 'student_ms', pin: string): Promise<void>; // Parent only
  getAccountSummary(): Promise<{
    provider: 'demo' | 'firebase';
    familyCode: string;
    parentEmailMasked: string;
    hasStudentPins: { student_es: boolean; student_ms: boolean };
  } | null>;
  signOut(): Promise<void>;
}
```

- **Session Persistence (`dadwork_auth_session_v1`)**: Stores ONLY `AuthSession` fields above. Never store plaintext passwords, PINs, `passwordHash`, `pinHash`, Firebase `idToken`/`refreshToken` inside `AuthSession` public display state, or `dadwork_gemini_api_key`. Validate `expiresAt > Date.now()` and role invariants (`role === 'student'` requires valid `studentId` and `allowedStudentIds.length === 1`) on load; fail closed to `null` if invalid.
- **Adapter Selection**: If `dadwork_firebase_config` contains valid `{ apiKey, authDomain, projectId }` and `mode !== 'demo'`, instantiate `FirebaseAuthAdapter`; otherwise instantiate `LocalDemoAuthProvider`.

### 3.2 `LocalDemoAuthProvider` (Immediate GitHub Pages Testing)

- **Storage Keys**:
  - `dadwork_auth_session_v1` — active `AuthSession`.
  - `dadwork_family_account_v1` — local family credential store:
    ```json
    {
      "version": 1,
      "familyId": "fam_9f3c2a1b",
      "familyCode": "DAD-4829",
      "parent": {
        "uid": "parent_4a12e8",
        "emailNormalized": "parent@example.com",
        "salt": "32-hex-chars",
        "passwordHash": "64-hex-chars-sha256"
      },
      "students": {
        "student_es": { "studentId": "student_es", "gradeBand": "Elementary School", "pinSalt": "32-hex-chars", "pinHash": "64-hex-chars-sha256" },
        "student_ms": { "studentId": "student_ms", "gradeBand": "Middle School", "pinSalt": "32-hex-chars", "pinHash": "64-hex-chars-sha256" }
      },
      "createdAt": 1765338777000,
      "updatedAt": 1765338777000
    }
    ```
- **Salted SHA-256 Hashing (Fail-Closed Web Crypto)**:
  - Generate random 16-byte salts via `crypto.getRandomValues(new Uint8Array(16))`.
  - Compute digests exclusively via `crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${secret}`))`.
  - Verify digests using a constant-time string comparison helper (`timingSafeEqualHex(a, b)`).
  - If `window.crypto?.subtle` is unavailable (insecure non-HTTPS context), fail closed with an explicit notice (`HTTPS or localhost required for Web Crypto`); **never** fall back to plaintext or reversible encoding.
- **Family Pairing Code (`DAD-XXXX`)**:
  - Generated via `crypto.getRandomValues` using 4 characters from unambiguous uppercase set `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (or 4 digits), normalized with `.trim().toUpperCase()`.
- **PIN & Password Validation + Rate Limiting**:
  - Parent password minimum 8 characters; Student PIN strictly `/^\d{4}$/`.
  - Enforce client-side throttle (`dadwork_auth_throttle_v1`): after 5 consecutive failed parent login or student PIN attempts, lock verification for 30 seconds and display remaining cooldown.
- **1-Click `"Create Test Parent + Student Accounts"` Helper**:
  - Available on `parent-auth` (with quick link from `student-auth` demo callout).
  - Generates a synthetic non-PII demo family (`demo.parent@dadwork.example`, random or clearly marked demo password, unique `DAD-XXXX` code, `student_es` PIN `1234`, `student_ms` PIN `5678`), hashes password and both PINs via `crypto.subtle.digest('SHA-256', ...)`, saves `dadwork_family_account_v1`, and displays the generated test credentials once in an escaped card for immediate Parent and Student login testing. (Never pre-populate real user emails or secrets in source files.)

### 3.3 `FirebaseAuthAdapter` (Firebase Auth REST + Firestore REST)

- **Config Storage (`dadwork_firebase_config`)**:
  - Stores **only** public Firebase Web client keys:
    ```json
    {
      "apiKey": "AIzaSy...",
      "authDomain": "dadwork-app.firebaseapp.com",
      "projectId": "dadwork-app",
      "appId": "1:123456789:web:abcdef"
    }
    ```
  - **Strict Reject Policy**: Validation MUST reject any JSON/object containing `private_key`, `private_key_id`, `client_email`, `client_x509_cert_url`, or `type: "service_account"`.
  - **Settings UI Hygiene**: Render saved `projectId` and `authDomain` via `escapeHtml()`. Keep the `apiKey` input blank (`value=""`) with a placeholder status pill when configured; never interpolate saved `apiKey` into HTML attributes.
- **REST Transport (Zero Extra `script-src` Dependencies)**:
  - Use `fetch()` directly against Firebase REST endpoints (consistent with `gemini.js`) rather than loading third-party Firebase JS SDK scripts, preserving `index.html`'s strict `script-src` allowlist:
    - Auth (`signUp`, `signInWithPassword`, `lookup`): `https://identitytoolkit.googleapis.com/v1/...`
    - Token Refresh: `https://securetoken.googleapis.com/v1/token`
    - Firestore Sync: `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/...` with `Authorization: Bearer ${idToken}`
  - Pass API key via `'x-goog-api-key'` header when supported or strip `?key=` / `AIza...` / `idToken` / `refreshToken` inside `sanitizeErrorMessage()` before displaying any error in DOM.
- **Firestore Multi-Tenant Schema & Student Auth Boundary**:
  - Paths: `families/{familyId}`, `families/{familyId}/students/{studentId}`, `families/{familyId}/units/{unitId}`.
  - **Security Boundary**: Parent login authenticates directly with Firebase Auth. Cross-device unauthenticated Student PIN lookup against Firestore MUST NOT rely on world-readable `families` or `pinHash` documents; until a Firebase Cloud Function / BFF endpoint (`verifyStudentPin`) mints scoped custom tokens (`{ familyId, role: 'student', studentId }`), student PIN sign-in pairs locally via `dadwork_family_account_v1` configured by the parent on that device.
- **CSP `connect-src` Update (`index.html`)**:
  - When live Firebase Auth / Firestore requests are wired in `index.html`, extend `<meta http-equiv="Content-Security-Policy">` `connect-src` to:
    ```text
    connect-src 'self' https://generativelanguage.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com;
    ```

---

## 4. COPPA & Security Guardrails (Non-Negotiable)

1. **COPPA Parent-Led Onboarding & Data Minimization**:
   - Only parents/guardians (requiring an explicit `18+ Parent/Guardian` confirmation checkbox on Sign Up) can register a family account. There is **zero** child self-signup route.
   - **Prohibited Minor Fields**: Never prompt for, store, or transmit child email addresses, phone numbers, last/full legal names, birthdates, school names, or physical addresses.
   - Child profiles contain strictly: opaque `studentId` (`student_es` | `student_ms`), `gradeBand` (`Elementary School` | `Middle School`), optional local display nickname (`dadwork_profile_names`, max 24 chars), and salted SHA-256 `pinHash`.
2. **XSS DOM & Event Sanitization**:
   - **Zero inline event handlers** (`onclick`, `onchange`, `onsubmit`, `onerror`) across `home`, `parent-auth`, `student-auth`, `sample-study`, and Settings views. Add a delegated `submit` listener (`data-submit-action`) in `bindDelegatedEvents()` calling `e.preventDefault()`.
   - Wrap **every** dynamic or user-provided field (`email`, `familyCode`, `projectId`, `authDomain`, display nicknames, error messages, sample unit text) in `escapeHtml()`.
   - All external footer, privacy, or documentation links MUST use `https://` (or trusted relative paths) and include `rel="noopener noreferrer"` when opening in a new tab (`target="_blank"`).
3. **Secret, Export & PCI Boundaries**:
   - `exportData()`, `copyUnitShareLink()`, and `#unit_data=` MUST strictly exclude `dadwork_auth_session_v1`, `dadwork_family_account_v1`, `dadwork_firebase_config`, `dadwork_gemini_api_key`, and `dadwork_profile_names`.
   - Extend `sanitizeErrorMessage()` to redact `AIza...`, `?key=`, `idToken`, `refreshToken`, and `Bearer <token>` strings.
   - Maintain PCI DSS SAQ-A isolation ([ADR-001](./ADR-001-Agent-and-Security-Baseline.md) §2.4): zero payment card inputs anywhere in client DOM or storage.

---

## 5. Implementation Checklist & Verification Gate

### 5.1 Builder Slice Assignments

1. **Builder #03 (`Frontend & UI Builder`)**:
   - Implement `home`, `parent-auth`, `student-auth`, and `sample-study` banner UI using Tailwind, `escapeHtml()`, `data-action` / `data-submit-action`, and `rel="noopener noreferrer"` on footer/privacy links.
   - Update `renderHeader()`, `renderDashboard()`, and `renderUnitsList()` to hide restricted parent controls when unauthenticated or logged in as `student`.
   - Add Parent Account, Student PIN management, and Firebase Config cards to `renderSettingsView()` (leaving `apiKey` input blank when saved).
   - Update `index.html` CSP `connect-src` with `https://identitytoolkit.googleapis.com`, `https://securetoken.googleapis.com`, and `https://firestore.googleapis.com`.
2. **Builder #05 (`State, Quiz & Progression Builder`)**:
   - Implement `LocalDemoAuthProvider` (salted SHA-256 Web Crypto, `DAD-XXXX` pairing code, 30s brute-force throttle, 1-click test family helper) and `FirebaseAuthAdapter` (REST client + `dadwork_firebase_config` service-account rejection).
   - Implement `isViewAllowed()`, `signOut()`, role-gated `navigate()` / `renderCurrentView()` / `bindDelegatedEvents()`, `student` locking on `switchStudent()`, `exportData()`, `resetDefaults()`, `copyUnitShareLink()`, and `checkForSharedUrlUnit()`.
   - Extend `sanitizeErrorMessage()` to redact Firebase tokens and auth secrets.
3. **Builder #06 (`Docs & Release Builder`)**:
   - Author user documentation in `Docs/04-User-Docs/` covering Public Home & Try Sample Unit, Parent Sign Up / Student Pairing (`DAD-XXXX` + 4-digit PIN), Demo Testing helper, and Firebase setup.
   - Verify zero hardcoded credentials or `.git/config` secrets before push.

### 5.2 Release Gate

All Phase 3 code changes MUST pass:
1. **Local Ollama QA**: `codegemma:2b` (syntax/diff), `qwen2.5:3b-64k` (full `bundle.js` state-machine & RBAC trace), `gemma3:4b` (Home/Auth/Student UX & offline edge cases).
2. **Independent Security Audits (`gemini-4-neon`)**: Agent #07 (COPPA/PII isolation & secret hygiene) and Agent #08 (XSS, CSP `connect-src`, RBAC fail-closed verification, and PCI boundary).
3. **`dadwork-release-gate`**: Final clean-tree and zero-secret check.
