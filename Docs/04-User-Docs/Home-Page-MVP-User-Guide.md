# DadWork Home Page MVP — User & Testing Guide

- **Live Web App**: [https://joshaz-code.github.io/DadWork/](https://joshaz-code.github.io/DadWork/)
- **Architecture References**:
  - [ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md](../02-Architecture/ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md)
  - [ADR-004-Firestore-Sync-and-Security-Rules.md](../02-Architecture/ADR-004-Firestore-Sync-and-Security-Rules.md)
  - [ADR-005-Cloud-Function-Student-Auth.md](../02-Architecture/ADR-005-Cloud-Function-Student-Auth.md)
  - [ADR-006-Practice-Area-Distribution-and-Handoff.md](../02-Architecture/ADR-006-Practice-Area-Distribution-and-Handoff.md)

---

## 1. Public Home Page (`home` view)

When an unauthenticated user visits DadWork, they land on the public **Home Page** instead of jumping directly into a student dashboard.

| MVP Element | What It Does |
|---|---|
| **Header Navigation** | Displays the `DadWork` brand, **👀 Try Sample**, **🎒 Student Login**, and **👨‍👩‍👧‍👦 Parent Sign In** buttons. |
| **Hero & Dual Entry CTAs** | Introduces DadWork with COPPA-aligned trust badges (`Zero Ads`, `Parent-Led`) and splits users into **Parent Sign Up / Sign In** vs. **Student Login** vs. **Try Sample Lesson**. |
| **How DadWork Works (3 Steps)** | Explains the core workflow: (1) Snap/upload homework with automatic EXIF stripping, (2) Kitchen Table Lessons & diagrams, (3) Paced quizzes & score progression. |
| **Privacy & Kid-Safety Section** | Highlights parent-led accounts, EXIF/GPS metadata stripping, role-isolated student portal, and Firebase-ready authentication. Includes **Read Privacy & COPPA Safety Summary** modal. |

---

## 2. Parent / Guardian Portal (`parent-auth` & Parent Views)

Designed for parents/guardians (18+) to manage the family account, upload homework, and review progress.

| Element | What It Does |
|---|---|
| **Sign In / Create Account Tabs** | Parents sign in with email/password or create a family account (requires 18+ guardian confirmation, sets optional local child nicknames and 4-digit student PINs). |
| **⚡ Quick Test Family Button** | 1-click button (`Create Test Parent + Student Accounts`) that seeds a test family (`parent@dadwork.test` / `DadWorkTest123!`, Family Code `DAD-2026`, Elementary PIN `1111`, Middle School PIN `2222`) so you can test both portals immediately. |
| **Parent Header & Controls** | Shows **Viewing: [Profile] ⇄ Switch**, **Add Homework Packet**, **Settings**, **Family Code** badge, and **Sign Out**. |
| **Parent Settings (`settings`)** | Shows **Cloud Sync Active** status + **Sync Now** button, lets parents update 4-digit Student PINs (synced to Firestore), save a **Google Gemini Vision API Key**, customize local display nicknames, and export/reset profile data. |
| **Edit & Delete Units** | Parents can click **✏️ Edit** (to update title, subject, grade level, or Draft/Published visibility) or **🗑️ Delete** on any unit card or inside Study View, syncing changes directly to Firestore. |
| **📱 Hand to Child & Hand Back Lockout** | Parents can click **📱 Hand to Child** in the header to lock parent controls, clear parent tokens, and switch into the child's Practice Area. Exiting requires clicking **🔒 Hand Back to Parent** and re-entering the parent email & password. |
| **Draft → Publish & Print PDF** | New units can be saved as **📝 Draft** (parent-only) or **✓ Published**; Study View includes **🖨️ Print / PDF** and **📤 Share** (`?unit=` deep link). |

---

## 3. Student Portal (`student-auth` & Student Views)

Designed for elementary and middle-school students with strict role isolation.

| Element | What It Does |
|---|---|
| **Student Login (`student-auth`)** | Student enters the parent-provided **Family Code** (e.g., `DAD-7K9P2M`), selects their grade profile (`Elementary` or `Middle School`), and enters their **4-digit PIN**. |
| **🎯 Practice Area** | Default student landing view organizing published units into **🆕 New / To Do**, **📝 In Progress**, and **🏆 Mastered (80%+)** with subject filtering (`Math`, `Science`, etc.). |
| **Locked-Down Student Views** | Students can access **Dashboard**, **My Units**, **Study Guides / Flashcards / Diagrams / Scratchpad**, **Quizzes**, **Progression Graphs**, and **Dad Joke Locker**. |
| **Blocked Parent Controls** | Upload Homework, Settings, Profile Switching, Share Link Generation, and JSON Export are hidden and blocked at the router/controller level during student sessions. |

---

## 4. Auth & Cloud Sync (Firebase + Local Demo Coexistence)

- **Zero-Setup Cloud Sync (`firebase-config.js`)**: Public Firebase Web App config is baked into `firebase-config.js`, so every Parent Sign Up / Sign In authenticates against Firebase Auth and syncs family pairing (`families/{familyCode}`), study units (`families/{familyCode}/units/{unitId}`), and quiz attempts across Parent and Student devices automatically.
- **Cross-Device Student Pairing (Phase 5 Cloud Auth)**: Students on any phone, tablet, or laptop enter their parent's 6-character **Family Code** (e.g., `DAD-7K9P2M`) + **4-digit PIN** on the Student Login page. The `verifyStudentPin` Cloud Function verifies the PIN server-side and issues a scoped Firebase token so all Firestore reads/writes require authentication.
- **1-Click Local Demo (`DAD-2026`)**: Clicking **Create Test Parent + Student Accounts** still works offline/locally with `DAD-2026` (`1111` / `2222`) without touching Cloud Functions or Firestore.
- **Firestore Security Rules (`firestore.rules`)**: Deploy `verifyStudentPin` first (`firebase deploy --only functions:verifyStudentPin --project dadwork`), then publish [`firestore.rules`](../../firestore.rules) in **Firebase Console → Firestore Database → Rules** (or `firebase deploy --only firestore:rules --project dadwork`).
