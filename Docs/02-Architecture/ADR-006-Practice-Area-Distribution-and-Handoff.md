# ADR-006: Practice Area, Draft/Publish Status, Same-Device Handoff Lockout & Secure Deep Links

- **Status**: Accepted (Ready for Build)
- **Date**: 2026-12-31
- **Decision Makers**: Agent #02 (System Architect, `gemini-4-neon`), Agent #01 (Lead Orchestrator, `gemini-4-hydrogen`)
- **Extends**: [ADR-001-Agent-and-Security-Baseline.md](./ADR-001-Agent-and-Security-Baseline.md), [ADR-005-Cloud-Function-Student-Auth.md](./ADR-005-Cloud-Function-Student-Auth.md)
- **Implements**: [P1-Practice-Area-and-Handoff-Spec.md](../01-Product/P1-Practice-Area-and-Handoff-Spec.md)
- **Applies To**: `bundle.js`, `styles.css`, `index.html` (no mandatory `firestore.rules` or Cloud Function redeploy)

---

## 1. Context

Phase 5 ([ADR-005](./ADR-005-Cloud-Function-Student-Auth.md)) locked down Firestore with Cloud Function student PIN auth and parent Edit/Delete controls. P1 addresses how study units are staged, delivered, practiced, and handed to a child on **either** a separate device or the **same** parent device:

1. **Draft vs. Published control** so parents can review AI-generated units before exposing them to a child.
2. **Same-Device Handoff ("Hand Device to Student")** where a parent hands a phone/tablet directly to a child without leaving usable Firebase parent tokens in `sessionStorage`, and requires parent re-authentication to exit back to Parent UX.
3. **Student Practice Area** organizing published units into **New / To Do**, **In Progress**, and **Mastered (80%+)** with subject filtering across all three buckets.
4. **Secure `?unit=<unitId>` deep links** (replacing `#unit_data=` payload sharing) with 1-tap `navigator.share()` and **Print / Save as PDF** (`@media print` + `window.print()`).

---

## 2. Unit `status` Field & `firestore.rules` Compatibility

### 2.1 Schema Extension (`sanitizeUnitObject()` in `bundle.js`)

Add `status: 'draft' | 'published'` to `sanitizeUnitObject()` (`bundle.js:113–198`):

```js
const rawStatus = typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';
const status = rawStatus === 'draft'
  ? 'draft'
  : (rawStatus === 'published' || rawStatus === '' ? 'published' : 'draft');
```

- **Backward compatibility**: legacy units in `localStorage`, `INITIAL_UNITS`, or Firestore without a `status` field (`''`) default to `'published'`.
- **Fail-safe on unexpected strings**: unknown non-empty values normalize to `'draft'` so malformed/untrusted data is never accidentally exposed to students.
- `prepareUnitForFirestore()` (`bundle.js:606`) and `mergeRemoteUnits()` (`bundle.js:4275`) both propagate `status` automatically via `sanitizeUnitObject()` / object spread.

### 2.2 `firestore.rules` Compatibility (Zero Breaking Change)

Verified against current [`firestore.rules`](../../firestore.rules) (lines 81–105):

| Rule | Current Behavior | Compatible with `status`? |
|---|---|---|
| `units` `allow create` | Requires `isFamilyOwner`, valid `studentId`, `request.resource.data.id == unitId` (no closed key allowlist) | Yes — parents can create `'draft'` or `'published'` units immediately |
| `units` `allow update` (parent) | Requires `isFamilyOwner`, valid `studentId`, immutable `id` | Yes — parents can toggle `status` and `updatedAt` freely |
| `units` `allow update` (student) | `affectedKeys().hasOnly(['attempts', 'updatedAt'])` | Yes — students **cannot** modify `status` |
| `units` `allow read` (student) | `isStudentOf(familyCode, resource.data.studentId)` | Compatible — UI filters Drafts out immediately without requiring a rules redeploy |

> [!NOTE]
> **Optional Future Rules Hardening (Not Required for P1 Rollout):**
> To enforce Draft hiding server-side in a future release:
> - Parent `create`/`update`: `(!('status' in request.resource.data) || request.resource.data.status in ['draft', 'published'])`
> - Student `read`/`update`: add `&& resource.data.get('status', 'published') == 'published'`
>
> **Composite Query Caveat**: Adding `status` to `allow read` causes Firestore's static query analyzer to reject `fetchUnitsForStudent`'s current `where studentId == normId` query. Before enabling that rule, **backfill `status: 'published'`** on all legacy `units` docs and update `fetchUnitsForStudent()` to filter by both `studentId == normId` **and** `status == 'published'` (otherwise legacy docs without `status` will be omitted).

---

## 3. Same-Device Handoff & "Hand Back" Security Architecture

### 3.1 Core Design: Zero Parent Tokens During Handoff

In Firebase mode, `sessionStorage['dadwork_firebase_tokens_v1']` holds the parent's `idToken` and `refreshToken`. Setting a `lockedHandoff: true` flag alone would leave live parent credentials in the browser tab.

Therefore, entering Handoff uses a **zero-token downgrade**:
1. **Flush & purge**: In Firebase mode, run best-effort `await this.syncWithCloud({ silent: true })` so newly published units reach the device, then **hard-purge** `sessionStorage['dadwork_firebase_tokens_v1']` (`FirebaseAuthAdapter.clearTokens()`) and delete `localStorage['dadwork_family_account_v1']` (which contains `salt` and both children's `pinHash` values; it is re-fetched cleanly when the parent unlocks).
2. **Offline study & local attempt logging**: The child studies and takes quizzes offline against `localStorage['dadwork_study_units_v1']` with **zero cloud credentials** and **zero PIN required**.
3. **Sync on Parent Unlock**: When the parent re-authenticates via the **Parent Unlock Modal**, `syncWithCloud()` merges local + remote attempts **and pushes any local-only attempts up to Firestore** via `FirestoreSyncClient.syncUnitAttempts()`.
4. **Local Demo (`DAD-2026`) Mode**: Keep `localStorage['dadwork_family_account_v1']` intact (it stores `passwordHash` needed for offline unlock), write `lockedHandoff: true` to `dadwork_auth_session_v1`, and verify the parent password (`DadWorkTest123!`) locally with `sha256SaltedHex()` + `constantTimeEqual()`.

```mermaid
sequenceDiagram
  autonumber
  actor P as Parent
  actor C as Student
  participant App as DadWorkApp (UI)
  participant LS as localStorage
  participant SS as sessionStorage
  participant FB as Firebase Auth & Firestore

  P->>App: Click "Hand Device to Student" (select child)
  alt Firebase mode
    App->>FB: Best-effort syncWithCloud()
    App->>SS: clearTokens() (purge idToken & refreshToken)
    App->>LS: Remove dadwork_family_account_v1 (salt/pinHash)
  end
  App->>LS: Save AuthSession (role='student', lockedHandoff=true, handoffParentEmailMasked)
  App-->>C: Route to Student Practice Area ('units'), hide Parent UI & Drafts

  Note over C,App: Refresh preserves lockedHandoff=true.<br/>Zero parent tokens exist in sessionStorage.

  C->>App: Complete Quiz
  App->>LS: Append attempt to unit.attempts (no cloud call while locked)
  App-->>C: Quiz Results -> "Back to Practice Area" (never auto-returns to Parent)

  P->>App: Click "Hand Back to Parent" -> Parent Unlock Modal
  alt handoffProvider == 'firebase'
    P->>App: Enter Parent email + password
    App->>FB: signInWithPassword -> fresh parent tokens
    App->>FB: findFamilyByOwnerUid (verify familyCode == handoffFamilyCode)
    alt Family mismatch
      App->>SS: clearTokens() & restore lockedHandoff session
      App-->>P: Reject unlock (wrong parent account)
    else Match
      App->>LS: Save Parent AuthSession (lockedHandoff=false)
      App->>FB: syncWithCloud() -> fetch remote & push local-only attempts
    end
  else handoffProvider == 'local' (DAD-2026)
    P->>App: Enter Parent password
    App->>LS: constantTimeEqual(sha256(salt + ":" + pw), passwordHash)
    App->>LS: Restore Parent AuthSession (lockedHandoff=false)
  end
  App-->>P: Route to Parent Dashboard
```

### 3.2 `AuthSession` Schema (`localStorage['dadwork_auth_session_v1']`)

```json
{
  "version": 1,
  "role": "student",
  "studentId": "student_es",
  "familyCode": "DAD-7K9P2M",
  "provider": "firebase",
  "uid": "",
  "emailMasked": "",
  "createdAt": "2026-12-31T18:00:00.000Z",
  "lockedHandoff": true,
  "handoffParentEmailMasked": "da***@example.com",
  "handoffProvider": "firebase",
  "handoffFamilyCode": "DAD-7K9P2M"
}
```

- **Strict PII rule**: `handoffParentEmailMasked` MUST be produced by `maskEmail()` (capped at 80 chars). Never store plaintext parent email or password in `localStorage`.
- **Fail-closed `DadWorkAuth.getSession()` update (`bundle.js:1235–1259`)**:
  ```js
  const lockedHandoff = raw.lockedHandoff === true && raw.role === 'student';
  if (provider === 'firebase' && !lockedHandoff) {
    const tokens = FirebaseAuthAdapter.getTokens();
    if (!tokens?.refreshToken) return null;
  }
  ```
  - Only `role === 'student'` may omit Firebase tokens when `lockedHandoff === true`. A tampered record with `role: 'parent'` and `lockedHandoff: true` still fails closed (`return null`).
  - Sanitize `handoffProvider` to `'firebase' | 'local'` and `handoffFamilyCode` against `/^DAD-[A-Z0-9]{4,8}$/`.

### 3.3 Required Guards During `lockedHandoff === true`

1. **`handDeviceToStudent(targetStudentId)`**:
   - Guard `if (this.session?.role !== 'parent' || this.session?.lockedHandoff) return;`.
   - Normalize `targetStudentId` via `normalizeStudentId()`.
   - Stop `activeQuizRunner`; clear `activeUnitId = null`, `packetPages = []`, `window._pendingNewUnit = null`, `selectedSubjectFilter = 'ALL'`.
   - Purge tokens & `dadwork_family_account_v1` (Firebase mode only), persist locked `AuthSession`, and navigate to `'units'` (Student Practice Area).
2. **Cloud-call guards while locked**:
   - Guard `init()` (`bundle.js:4374`), `syncWithCloud()` (`bundle.js:4300`), and quiz completion callback (`bundle.js:5752`) with `&& !this.session.lockedHandoff` so locked offline quizzes save cleanly to `localStorage` without `"Session expired"` noise.
3. **Header & `signOut()` lockout**:
   - When `this.session?.lockedHandoff === true`, replace the header **Sign Out** button with **🔒 Hand Back to Parent** (`data-action="open-parent-unlock"`).
   - Guard `DadWorkApp.signOut()` (`bundle.js:4713`): if `this.session?.lockedHandoff`, open the Parent Unlock Modal instead of signing out.
   - `isViewAllowed()` inherits strict `role === 'student'` scope (`['dashboard', 'units', 'study', 'quiz', 'progression', 'jokes']`) — `home`, `parent-auth`, `student-auth`, `upload`, `settings`, and `sample-study` remain blocked.
4. **Quiz Completion UX (`QuizRunner.renderSummary`, `bundle.js:3724`)**:
   - Add a **← Back to Practice Area** button (`data-action="navigate" data-view="units"`). Finishing a quiz or clicking "Done" keeps the student inside Results / Practice Area — never auto-routes to Parent UX.

### 3.4 Parent Unlock Modal & Attempt Flush

- **New method**: `DadWorkAuth.unlockParentFromHandoff({ email, password })` (reusing the `'parent'` throttle bucket via `checkAuthThrottle('parent')` / `recordAuthFailure('parent')` so unlock attempts share the parent rate limit).
- **Modal UI** (`openParentUnlockModal()`):
  - Display `handoffParentEmailMasked` via `textContent` (hint only).
  - If `handoffProvider === 'firebase'`: required `<input type="email">` + required `<input type="password">`. After `signInParent()` resolves, **verify `res.familyCode === lockedSession.handoffFamilyCode`**; on mismatch, immediately call `FirebaseAuthAdapter.clearTokens()`, restore `lockedSession` into `localStorage`, and reject with `"Sign in with the same parent account that locked this device."` (prevents cross-account hijack of local unsynced attempts).
  - If `handoffProvider === 'local'` (`DAD-2026`): password-only `<input type="password">`. Verify `sha256SaltedHex(localFamily.salt, password)` against `localFamily.passwordHash` using `constantTimeEqual()`. Restore parent session (`role: 'parent'`, `lockedHandoff: false`).
  - Include a secondary **Forgot password? Sign out & clear device session** link inside the modal that requires confirmation and calls `forceSignOut()` (clears session, tokens, and in Firebase mode removes `dadwork_family_account_v1` & `dadwork_study_units_v1` — prevents soft-lockout with zero access to Parent UX).
- **Critical Sync Fix (`syncWithCloud()` parent branch, `bundle.js:4304–4313`)**:
  Currently `mergeRemoteUnits(remoteUnits)` retains local attempts in memory but **never pushes them back to Firestore** when `remoteUnits.length > 0`. Update the parent branch to:
  1. Snapshot remote attempt key sets (`${att.timestamp}|${att.attemptNumber ?? ''}|${att.score ?? ''}`, matching `mergeAttempts()` at `bundle.js:783`) keyed by `unit.id`.
  2. Call `this.mergeRemoteUnits(remoteUnits)`.
  3. For each merged unit containing at least one attempt key absent from `remoteAttemptKeys.get(unit.id)`, call `await FirestoreSyncClient.syncUnitAttempts(this.session.familyCode, unit, idToken)` (best-effort via `Promise.allSettled`).
  This guarantees every attempt completed during locked Firebase handoff (or offline) syncs immediately on Parent Unlock.

### 3.5 Threat Model & Accepted Residual Risks

| Risk | Mitigation / Boundary |
|---|---|
| Child uses DevTools / console to call Firestore as parent during handoff | **Eliminated** — `sessionStorage['dadwork_firebase_tokens_v1']` is purged on handoff |
| Child reads `salt` + sibling `pinHash` from `localStorage` during Firebase handoff | **Eliminated** — `dadwork_family_account_v1` is removed on Firebase handoff |
| Child navigates to `/upload`, `/settings`, or Parent Dashboard by refresh/URL | **Blocked** — `lockedHandoff` persists in `localStorage`; `isViewAllowed()` locks to student views |
| Third party unlocks another parent's pending local handoff with a different Firebase account | **Blocked** — `familyCode` equality check reverts tokens & session on mismatch |
| Child inspects sibling units or `dadwork_gemini_api_key` in raw `localStorage` via DevTools | **Accepted residual risk** — preserving `this.units` prevents losing unsynced local-only images (`> 200KB` stripped in Firestore) and `DAD-2026` units; preserving API key avoids re-entry on every handoff. OS-level profiles / Guided Access cover adversarial DevTools access |

---

## 4. Student Practice Area, Subject Filter & Draft/Publish Toggle

### 4.1 Default View & Strict Student Filtering

- Set the default authenticated student view to `'units'` (**Student Practice Area**) in `DadWorkApp` constructor (`bundle.js:4192`), `handleStudentSignIn()` (`bundle.js:5266`), and `handDeviceToStudent()`. (`'dashboard'` remains accessible from the nav tab.)
- Enforce draft exclusion in **both** `getStudentUnits()` (`bundle.js:4349`) and `getActiveUnit()` (`bundle.js:4359`) whenever `this.session?.role === 'student'`:
  ```js
  (u.status || 'published') === 'published'
  ```
  (Also enforce in `shareResultToDad()` and `viewUnitProgression()` so a student can never open or share a Draft unit by ID.)
- Parent views (`this.session?.role === 'parent'`) continue to see both `'draft'` and `'published'` units, with explicit status badges.

### 4.2 Bucket Logic & Subject Filter

Add pure helper `classifyPracticeBucket(unit)`:

| Bucket | Label | Rule |
|---|---|---|
| `'new'` | 🆕 New / To Do | `attempts.length === 0` |
| `'in_progress'` | 📝 In Progress | `attempts.length > 0 && bestPct < 80` |
| `'mastered'` | 🏆 Mastered (80%+) | `attempts.length > 0 && bestPct >= 80` |

Where `bestPct = attempts.reduce((max, a) => Math.max(max, Math.min(100, Math.max(0, Number(a?.percentage) || 0))), 0)`. Using `bestPct` (not `latest.percentage`) ensures a student who masters a unit does not lose their Mastered badge when retaking for practice.

- **Subject Filter Bar**: Baseline `['ALL', 'Math', 'Spelling', 'Vocabulary', 'Science', 'Social Studies']` plus any unique custom `unit.subject` values present in visible units (case-insensitively deduped, rendered through `escapeHtml()`).
- Apply `this.selectedSubjectFilter` **before** bucketing so all three buckets and their counts reflect the selected subject, showing a friendly empty-state line when a bucket has zero matches.

### 4.3 Parent `Draft` / `Publish` Controls

- **`toggleUnitStatus(unitId)`**:
  - Guard `if (this.session?.role !== 'parent') return;`.
  - Flip `unit.status = unit.status === 'draft' ? 'published' : 'draft'`, set `unit.updatedAt = new Date().toISOString()`.
  - Call `this.saveUnits()` and re-render current view.
  - If `this.session.provider === 'firebase' && this.session.familyCode`, call `FirestoreSyncClient.upsertUnit(this.session.familyCode, unit, idToken)` (surface `sanitizeErrorMessage()` warning if offline while keeping local edit).
- Render delegated button `data-action="toggle-unit-status" data-unit-id="${safeUnitId}"` (zero inline `onclick`) on parent unit cards (`renderDashboard()`, `renderUnitsList()`) and `renderStudyView()` header.
- Include a Draft / Published `<select id="edit-unit-status">` in `openEditUnitModal()` / `saveEditedUnit()` (`bundle.js:7108–7192`) and a Draft vs. Publish choice in `confirmAndSavePendingUnit()` (`bundle.js:6374`).

---

## 5. Secure `?unit=<unitId>` Deep Links & Print / Save as PDF

### 5.1 Replacing `#unit_data=` with `?unit=<unitId>`

Update `copyUnitShareLink(unitId)` (`bundle.js:6399–6430`):
1. Guard `if (this.session?.role !== 'parent') return;`.
2. Locate `unit` scoped to `this.currentStudentId`. If `unit.status === 'draft'`, block/prompt the parent to publish first (avoid sharing a dead link).
3. Emit a minimal, PII-free opaque link (never include `student`, `familyCode`, `title`, or `#unit_data=`):
   ```js
   const shareUrl = `${window.location.origin}${window.location.pathname}?unit=${encodeURIComponent(unit.id)}`;
   ```
4. **Share transport**:
   - Prefer `navigator.share({ title: 'DadWork Study Unit', text: 'Open this study unit in DadWork:', url: shareUrl })` (generic copy with zero child PII in OS share sheets); silently ignore `AbortError` cancellations.
   - Fallback to `navigator.clipboard.writeText(shareUrl)` (and `prompt()` fallback if clipboard API is unavailable).

### 5.2 Auth-First `checkForSharedUrlUnit()` & `#unit_data=` Deprecation

Define `STORAGE_KEY_PENDING_DEEP_LINK = 'dadwork_pending_deep_link_unit_v1'` in **`sessionStorage`** (tab-scoped, auto-cleared on close).

1. **Parsing (`checkForSharedUrlUnit()`, `bundle.js:4625`)**:
   - **Cleanly deprecate `#unit_data=`**: stop decoding/importing Base64 unit payloads from URL hashes (closes untrusted injection and PII-in-URL leakage). Scrub the hash via `history.replaceState(null, '', window.location.pathname)` and display a safe notice (`"Legacy share links are no longer supported for privacy. Ask your parent for the new link."`).
   - For `?unit=<id>` (`URLSearchParams`): validate `/^[A-Za-z0-9_-]{1,120}$/`. Scrub the URL immediately via `history.replaceState(null, '', window.location.pathname)`.
   - If **unauthenticated**: save the validated ID into `sessionStorage[STORAGE_KEY_PENDING_DEEP_LINK]`. Retain existing public `'sample-study'` preview only if `INITIAL_UNITS.some(u => u.id === unitId)` (optional); otherwise navigate to `'student-auth'` with a safe banner (`"Sign in to open your shared study unit."`).
   - If **authenticated**: save to `sessionStorage` and resolve via `resolvePendingDeepLink()` (after `syncWithCloud()` finishes if Firebase).
2. **Resolution (`resolvePendingDeepLink()`)**:
   - Call after `syncWithCloud()` completes on init, `handleStudentSignIn()`, `handleParentSignIn()`, and `handleParentSignUp()`.
   - Read and **immediately delete** `STORAGE_KEY_PENDING_DEEP_LINK` (one-shot consume).
   - Locate `unit` in `this.units` by `id`:
     - Student: require `unit.studentId === normalizeStudentId(this.session.studentId) && (unit.status || 'published') === 'published'`.
     - Parent: allow any family unit (switch `this.currentStudentId = unit.studentId` if needed).
   - **No existence oracle**: whether the unit is missing, belongs to a sibling, or is a Draft for a student, show the **exact same generic safe notice** (via `textContent`): `"That study unit isn't available for this account yet. Check with your parent or choose a unit below."` and route to `'units'`.
   - On match, call `this.openStudyUnit(unit.id)`.

### 5.3 Print / Save as PDF (`styles.css` + `bundle.js`)

- Add **🖨️ Print / Save as PDF** button (`data-action="print-unit"`) in `renderStudyView()` header (`bundle.js:3815`), available to Parent, Student, and Sample Preview.
- Delegated handler executes `window.print()` only (zero inline `onclick`, zero `document.write()`, zero popup windows, **no CSP changes**).
- Add `@media print` block to `styles.css`:
  - Hide `#app-header`, `footer`, `.no-print`, study action toolbar buttons, tab switcher bar, `#packet-original-viewer`, audio/speak controls, and `#math-scratchpad-canvas` controls.
  - Force `#study-panel-lesson` and `#study-panel-memory` visible (so the full study guide + flashcards/spelling list print together even if another tab was active) while hiding `#study-panel-scratchpad` and interactive quiz controls.
  - Reset shadows/gradients to clean dark-on-white typography with `break-inside: avoid` on study/flashcard blocks.

---

## 6. Builder Assignments & Verification Gate

1. **Agent #05 (`State, Quiz & Progression Builder`)**:
   - Add `status` (`'draft' | 'published'`, legacy default `'published'`) to `sanitizeUnitObject()`.
   - Add `classifyPracticeBucket()`, `toggleUnitStatus()`, `handDeviceToStudent()`, `DadWorkAuth.unlockParentFromHandoff()`, `forceSignOut()`, `resolvePendingDeepLink()`, and parent-unlock attempt flush in `syncWithCloud()`.
   - Update `DadWorkAuth.getSession()` (`lockedHandoff` rule for `role === 'student'`), `getStudentUnits()` / `getActiveUnit()` (draft exclusion for students), cloud-call guards during locked handoff, `copyUnitShareLink()` (`?unit=` + `navigator.share()`), and `checkForSharedUrlUnit()` (`#unit_data=` deprecation + `sessionStorage` pending ID).
2. **Agent #03 (`Frontend & UI Builder`)**:
   - Build Student Practice Area (`renderUnitsList()` 3-bucket layout + dynamic Subject Filter Bar across all buckets), default student landing to `'units'`, Parent Draft/Publish badges & toggle (`data-action="toggle-unit-status"`), `edit-unit-status` field, new-packet Draft/Publish choice.
   - Build **📱 Hand Device to Student** control (selecting target child), header **🔒 Hand Back to Parent** locked state, **Parent Unlock Modal** (with masked email hint + forgot-password reset confirmation), and **← Back to Practice Area** button in `QuizRunner.renderSummary()`.
   - Add **🖨️ Print / Save as PDF** (`data-action="print-unit"`) to `renderStudyView()` and `@media print` styles in `styles.css`; bump `?v=` query on `bundle.js` and `styles.css` in `index.html`.
3. **Agent #06 (`Docs & Release Builder`)**:
   - Update parent/student guides and serve locally on `http://localhost:8080` for desktop/mobile viewport preview prior to GitHub Pages push.
4. **Release Gate**:
   - **Local Ollama QA** (`codegemma:2b`, `qwen2.5:3b-64k`, `gemma3:4b`) PASS.
   - **Security Audits**: Agent #07 (no plaintext parent email in `localStorage`, zero `salt`/`pinHash` during Firebase handoff, zero PII in `?unit=` links & share copy, `#unit_data=` removed, student draft/sibling isolation) and Agent #08 (zero parent tokens in `sessionStorage` during handoff, cross-account unlock hijack rejected, `lockedHandoff` fail-closed on `role === 'parent'`, delegated handlers + `escapeHtml()`/`textContent`, print CSP clean).
   - **Smoke Tests**: `DAD-2026` handoff + refresh persistence + quiz + unlock; Firebase handoff confirms empty `dadwork_firebase_tokens_v1` & `dadwork_family_account_v1` + quiz attempts sync to Firestore on unlock; Draft hidden from student & blocked via `?unit=<draftId>`; `?unit=<publishedId>` routes post-login; Print preview hides chrome and prints lesson + flashcards.
