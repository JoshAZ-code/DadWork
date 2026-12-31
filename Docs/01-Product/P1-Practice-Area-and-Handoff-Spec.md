# P1 Product Spec: Student Practice Area, Multi-Device Distribution & Same-Device "Hand Back" Lockout

- **Status**: Approved for Architecture (`ADR-006`)
- **Date**: 2026-12-31
- **Owner**: Agent #01 (Lead Orchestrator)
- **Prior Baseline**: [ADR-005-Cloud-Function-Student-Auth.md](../02-Architecture/ADR-005-Cloud-Function-Student-Auth.md), [Product-Roadmap.md](./Product-Roadmap.md)

---

## 1. Goals & User Outcomes

1. **Student Practice Area (Default Student View)**:
   - Organize published student units into three clear buckets:
     - **🆕 New / To Do** (0 attempts logged)
     - **📝 In Progress** (attempted, best score `< 80%`)
     - **🏆 Mastered (80%+)** (best score `>= 80%`)
   - Preserve the **Subject Filter Bar** (`ALL`, `Math`, `Science`, etc.) so students can filter across all three buckets by subject.
   - Maintain strict student isolation (`student_es` vs `student_ms`) and hide Draft units from students.

2. **Parent Draft → Publish Control**:
   - Parents can save/keep a newly created or edited unit as `'draft'` (visible only to Parent) or click **Publish to Practice Area** (`'published'`).
   - Legacy/existing units without a `status` field default to `'published'`.

3. **Same-Device Handoff ("Hand Device to Student") & "Hand Back" Lockout**:
   - Parent clicks **📱 Hand Device to Student** (selecting the target child profile) to enter a **Locked Student Handoff Session**.
   - **Security Requirement**: Parent tokens (`dadwork_firebase_tokens_v1`) must NOT remain usable for parent-only writes during student handoff; exiting back to Parent UX requires **Parent Re-Authentication** (entering the parent password via Firebase `signInWithPassword` or local `DAD-2026` hash check).
   - Finishing a quiz or clicking "Done" keeps the child inside the **Student Practice Area / Results** screen—never auto-routing back to Parent UX.
   - Refreshing the browser preserves Locked Student Mode.

4. **Secure Deep Links (`?unit=<unitId>`) & Printable PDF**:
   - Replace `#unit_data=` payload sharing with clean authenticated deep links (`?unit=<unitId>`) + 1-tap `navigator.share()` (with clipboard fallback), routing the user to that unit after authentication.
   - Add **🖨️ Print / Save as PDF** in Study View with `@media print` CSS hiding app chrome.

5. **Pre-Production Preview**:
   - Serve locally via HTTP (`http://localhost:8080`) for user review on desktop/mobile viewports prior to GitHub Pages push.
