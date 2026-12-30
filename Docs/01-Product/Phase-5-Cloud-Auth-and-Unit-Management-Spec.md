# Phase 5 Product Spec: Cloud Function Student PIN Auth, Longer Family Codes & Unit Management UI

- **Status**: Approved for Architecture (`ADR-005`)
- **Date**: 2026-12-30
- **Owner**: Agent #01 (Lead Orchestrator)
- **Prior Baseline**: [ADR-004-Firestore-Sync-and-Security-Rules.md](../02-Architecture/ADR-004-Firestore-Sync-and-Security-Rules.md), [Product-Roadmap.md](./Product-Roadmap.md)

---

## 1. Goals & User Outcomes

1. **Authenticated Student Sessions (`verifyStudentPin` Cloud Function)**:
   - Replace unauthenticated client-side `families/{familyCode}` reads and `units` reads/writes with a Firebase Cloud Function (`verifyStudentPin`) that verifies the 4-digit PIN server-side and mints a scoped Firebase Custom Token (`{ familyCode, role: 'student', studentId }`).
   - Client exchanges the Custom Token via Firebase Auth REST (`accounts:signInWithCustomToken`) for a standard Firebase `idToken` + `refreshToken`, so `firestore.rules` can enforce `request.auth != null` on **all** `families` and `units` reads and writes.
2. **Higher-Entropy Family Codes (`DAD-XXXXXX`)**:
   - Increase `generateFamilyCode()` from 4 characters (`32^4`) to **6 characters** (`32^6 ≈ 1.07 billion` combinations), while maintaining backward compatibility for existing `DAD-XXXX` families (`^DAD-[A-Z0-9]{4,8}$`).
3. **Parent Unit Management UI (Edit & Delete)**:
   - Allow parents in **My Units** / **Study View** to **Edit** a unit's title/subject/grade metadata or **Delete** an individual unit (wired to `FirestoreSyncClient.upsertUnit` and `FirestoreSyncClient.deleteUnit`).
4. **End-to-End Feature Documentation Standard**:
   - Publish a per-feature summary (`Docs/03-Engineering-Logs/Phase-5-Feature-Summary.md`) breaking down deliverables across every participating agent role.

---

## 2. Non-Negotiable Security & Compatibility Constraints

- **Zero Breaking Live Regression**: Do not publish the stricter `request.auth != null` `firestore.rules` until `verifyStudentPin` is deployed; keep `1-click DAD-2026` local demo mode working offline without hitting Cloud Functions.
- **No Raw PII**: `verifyStudentPin` and Firestore documents must never expose or store child names, raw emails, or plaintext PINs.
- **Rate Limiting / Brute-Force Protection**: `verifyStudentPin` must enforce per-`familyCode` / per-IP throttling or exponential backoff on failed PIN attempts.
- **Strict Claims & Rules**: Student custom tokens carry `{ familyCode, role: 'student', studentId }`, and `firestore.rules` restricts student tokens strictly to reading `units` where `resource.data.studentId == request.auth.token.studentId` and updating only `['attempts', 'updatedAt']`.
