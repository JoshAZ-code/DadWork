# DadWork Home Page MVP — User & Testing Guide

- **Live Web App**: [https://joshaz-code.github.io/DadWork/](https://joshaz-code.github.io/DadWork/)
- **Architecture Reference**: [ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md](../02-Architecture/ADR-003-Public-HomePage-MVP-and-Firebase-Auth-Adapter.md)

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
| **Parent Settings (`settings`)** | Lets parents update 4-digit Student PINs, connect **Firebase Auth & Firestore** (public Web config), save a **Google Gemini Vision API Key**, customize local display nicknames, and export/reset profile data. |

---

## 3. Student Portal (`student-auth` & Student Views)

Designed for elementary and middle-school students with strict role isolation.

| Element | What It Does |
|---|---|
| **Student Login (`student-auth`)** | Student enters the parent-provided **Family Code** (e.g., `DAD-2026`), selects their grade profile (`Elementary` or `Middle School`), and enters their **4-digit PIN**. |
| **Locked-Down Student Views** | Students can access **Dashboard**, **My Units**, **Study Guides / Flashcards / Diagrams / Scratchpad**, **Quizzes**, **Progression Graphs**, and **Dad Joke Locker**. |
| **Blocked Parent Controls** | Upload Homework, Settings, Profile Switching, Share Link Generation, and JSON Export are hidden and blocked at the router/controller level during student sessions. |

---

## 4. Auth Backend Mode (Local Demo vs. Firebase)

- **Active Today (Local Demo Auth)**: Uses Web Crypto salted SHA-256 hashing (`dadwork_family_account_v1` & `dadwork_auth_session_v1` in `localStorage`) with brute-force throttling so you can test all Parent and Student flows on GitHub Pages right away.
- **Ready for Firebase**: Once you create a Firebase project (Firebase Auth Email/Password enabled), open **Parent Settings → Firebase Auth & Firestore Config**, paste your public `apiKey` and `projectId`, and Parent Sign In / Sign Up will authenticate live against Firebase Auth.
