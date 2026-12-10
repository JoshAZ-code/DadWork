---
name: dadwork-local-qa
description: Repeatable on-device QA pipeline using local Ollama models (codegemma:2b, qwen2.5:3b-64k, gemma3:4b) with zero cloud leakage of student data.
---

# DadWork Local Ollama QA Pipeline

Run all three local QA agents via the `ollama-local` MCP server (`ollama_generate`) before requesting Security Audit sign-off or committing a release.

## Guardrails
- **Zero PII**: Never pass real student photos, names/identifiers outside generic persona labels, or API keys to any prompt.
- **Structured Verdict**: Every model prompt must request a single verdict (`PASS`, `WARN`, or `BLOCK`) plus concise bullet points.

---

## Stage 1: Fast Static & Diff QA (`codegemma:2b`)
- **Tool**: `call_mcp_tool` -> `ollama-local` / `ollama_generate`
- **Model**: `codegemma:2b`
- **Input**: Sanitized `git diff` of changed lines (or targeted changed function).
- **Prompt Template**:
  > You are Agent #09 (Fast Static & Diff QA) for DadWork App. Inspect this JS/HTML diff for syntax errors, unclosed backticks/braces, dead code, or accidental debug logs. Reply ONLY with `VERDICT: PASS|WARN|BLOCK` followed by up to 5 short bullets.

---

## Stage 2: Long-Context Regression QA (`qwen2.5:3b-64k`)
- **Tool**: `call_mcp_tool` -> `ollama-local` / `ollama_generate`
- **Model**: `qwen2.5:3b-64k`
- **Input**: Relevant sections or full context of `bundle.js` + summary of modified functions.
- **Prompt Template**:
  > You are Agent #10 (Long-Context Regression QA) for DadWork App. Cross-reference the modified functions against `bundle.js` for broken `window.DadApp.*` handlers, missing DOM IDs, state-flow bugs, or Gemini REST `inlineData` schema regressions. Reply with `VERDICT: PASS|WARN|BLOCK` and exact symbol names.

---

## Stage 3: UX, Persona & Edge-Case QA (`gemma3:4b`)
- **Tool**: `call_mcp_tool` -> `ollama-local` / `ollama_generate`
- **Model**: `gemma3:4b`
- **Input**: Modified UI copy, study guide/quiz templates, or modal error states.
- **Prompt Template**:
  > You are Agent #11 (UX, Persona & Edge-Case QA) for DadWork App. Check age-appropriateness for Middle School (`student_ms`: Marvel, FIFA, Fortnite) and Elementary (`student_es`: Minions, Dog Man, Henry Danger), plus offline/no-API-key clarity and mobile layout edge cases. Reply with `VERDICT: PASS|WARN|BLOCK` and actionable notes.
