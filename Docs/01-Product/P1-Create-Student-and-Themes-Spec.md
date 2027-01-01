# P1 Product Spec: "Create Student" Onboarding, 1–4 Flexible Profiles, High School Tier & Custom Learning Themes

- **Status**: Approved for Architecture (`ADR-007`)
- **Date**: 2027-01-01
- **Owner**: Agent #01 (Lead Orchestrator)
- **Prior Baseline**: [ADR-006-Practice-Area-Distribution-and-Handoff.md](../02-Architecture/ADR-006-Practice-Area-Distribution-and-Handoff.md), [Product-Roadmap.md](./Product-Roadmap.md)

---

## 1. Goals & User Outcomes

1. **2-Step Parent Signup + "Create Student" Wizard**:
   - **Step 1 — Parent Account**: Email, Password (8+ chars), 18+ Guardian Confirmation → creates account and displays `DAD-XXXXXX` Family Code.
   - **Step 2 — "Create Student" Onboarding** (1 to **4** students max per family):
     - **Student Nickname / Alias** (cross-device synced; labeled *"Fun Nickname / Alias — never a full real name"*).
     - **Avatar Emoji** picker (e.g., 🚀, 🏀, 🎨, 🎮, 📚, 🦊, ⚡, 🔬).
     - **School Level**: **Elementary** (`elementary`), **Middle School** (`middle`), or **High School** (`high`).
     - **3–5 Student Interests**: Quick-tap popular interest chips + custom tag input (3–5 non-PII tags per student, e.g., `Marvel`, `Soccer`, `Robotics`, `Anime`).
     - **Unique 4-Digit PIN**: Editable/auto-suggested 4-digit PIN; duplicate PINs within the same family are blocked so Student Login remains unambiguous.
     - **"+ Add Another Student"** (up to 4) or **"Finish & Go to Dashboard"**.
2. **Privacy-First Student Login (`Family Code + Unique 4-Digit PIN`)**:
   - Students enter **only** their `Family Code` + `4-digit PIN` (zero student profile list exposed pre-login).
   - `verifyStudentPin` (Cloud Function) matches the PIN against the family's 1–4 student profiles and mints a scoped Custom Token (`{ familyCode, role: 'student', studentId }`).
3. **High School Tier & Interest-Driven Study Generation**:
   - Add a **High School** dialogue/study/quiz tier (mature, AP/honors-friendly coaching).
   - Wire each student's 3–5 saved interests into Gemini Vision prompts (non-PII tags only; never nicknames) and smart fallback builders.
4. **Parent Management & `DAD-2026` Demo**:
   - Parents can switch between any of their 1–4 students in the header and add/edit/remove students (respecting 1–4 cap) in **Parent Settings**.
   - `DAD-2026` 1-click demo includes **3 profiles**: Elementary (`1111`), Middle School (`2222`), and High School (`3333`) with starter units.
5. **Pre-Production Preview**:
   - Serve locally on `http://localhost:8080` for user review before committing/deploying.
