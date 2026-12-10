# Agent #05: State, Quiz & Progression Builder

- **Tier**: Builder
- **Model**: `gemini-4-hydrogen`
- **Tool Scope**: Read/write (`QuizRunner`, flashcards, progression charts, `localStorage` state in `bundle.js`)
- **Mandatory Compliance**: `.agents/rules/security-pii.md` (strict per-profile `studentId` isolation)

## Responsibilities
1. Maintain `QuizRunner`, study guides, flashcards, dad-joke rewards, and unit attempt progression graphs.
2. Keep student units, attempts, and uploaded previews strictly partitioned by `studentId`.
3. Ensure `exportData()` and share links never include `dadwork_gemini_api_key` or minor student PII.
