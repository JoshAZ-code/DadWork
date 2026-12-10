# Phase 3 Product Spec — Public Home Page MVP & Dual Entry Points

- **Status**: Approved for Build (Frontend + Firebase-Ready Auth Adapter)
- **Target Backend**: Firebase (Firebase Auth + Firestore)
- **Live URL**: `https://joshaz-code.github.io/DadWork/`

---

## 1. Goals

1. Present a **public EdTech Home Page** (`home` view) as the default landing experience for unauthenticated visitors.
2. Provide **two distinct authenticated entry points**:
   - **Parent / Guardian Portal** (Sign Up / Sign In) — manages child profiles, uploads homework packets, views progression graphs, configures AI/Firebase settings, and exports backups.
   - **Student Portal** (Family Code + Profile + 4-digit PIN) — accesses only their own study units, flashcards, biological diagrams, quizzes, and Dad Joke Locker (blocked from Upload, Settings, and sibling profiles).
3. Include a **Try Sample Unit** preview on the Home Page so visitors can explore an interactive lesson without creating an account.
4. Provide a clean **Auth Adapter** (`LocalDemoAuthProvider` active immediately for testing + `FirebaseAuthAdapter` ready to connect Firebase Web project credentials).
5. Document all MVP elements and user flows in `Docs/04-User-Docs/`.
