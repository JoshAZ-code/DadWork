# AGENTS.md — DadWork App Multi-Agent Operating Guide

This document defines the **11-agent hierarchy**, model routing, quality gates, and non-negotiable security boundaries for developing and maintaining **DadWork App**.

## 1. Project Context

- **Repository**: `DadWork App` (static web app deployed to GitHub Pages)
- **Primary Stack**: Vanilla JavaScript (`bundle.js`, `index.html`, `styles.css`), Tailwind CSS, PDF.js, Mammoth.js, browser `localStorage`, and optional user-supplied Google Gemini Vision API key.
- **Documentation Layout**:
  - `Docs/01-Product/` — Product specs and user workflows
  - `Docs/02-Architecture/` — Architecture Decision Records (starting with [ADR-001-Agent-and-Security-Baseline.md](Docs/02-Architecture/ADR-001-Agent-and-Security-Baseline.md))
  - `Docs/03-Engineering-Logs/` — Build, debug, and test logs
  - `Docs/04-User-Docs/` — Parent and student usage guides
- **Mandatory Rules**: All agents MUST comply with [`.agents/rules/security-pii.md`](.agents/rules/security-pii.md).

---

## 2. The 11-Agent Hierarchy

Work is routed across four tiers based on reasoning depth, security criticality, and local verification cost.

| # | Agent Role | Tier | Model | Primary Responsibilities |
|---|---|---|---|---|
| 1 | **Lead Orchestrator** | Orchestration | `gemini-4-hydrogen` | Breaks down requests, delegates to builders/auditors/QA, resolves conflicts, and enforces release gates. |
| 2 | **System Architect** | Architecture | `gemini-4-neon` | Designs system boundaries, authors ADRs in `Docs/02-Architecture/`, defines data schemas and PCI/PII isolation. |
| 3 | **Frontend & UI Builder** | Builder | `gemini-4-hydrogen` | Implements responsive views, Tailwind layouts, biological diagrams, and XSS-safe DOM rendering. |
| 4 | **AI & Document Pipeline Builder** | Builder | `gemini-4-hydrogen` | Maintains Gemini Vision REST integration, canvas image compression, PDF.js/Mammoth.js parsing, and fallback builders. |
| 5 | **State, Quiz & Progression Builder** | Builder | `gemini-4-hydrogen` | Maintains `QuizRunner`, study guides, flashcards, progression graphs, and `localStorage` persistence. |
| 6 | **Docs & Release Builder** | Builder | `gemini-4-hydrogen` | Updates `Docs/`, `README.md`, release notes, and enforces clean Git/GitHub Pages deploys without leaked credentials. |
| 7 | **Privacy & PII Security Auditor** | Security Audit | `gemini-4-neon` | Audits student PII isolation, EXIF/metadata stripping, URL/share-link safety, and secret/token hygiene. |
| 8 | **AppSec & Payment Boundary Auditor** | Security Audit | `gemini-4-neon` | Audits XSS DOM sanitization, CSP/external script integrity, and hosted-field PCI DSS payment boundaries. |
| 9 | **Fast Static & Diff QA** | Local Ollama QA | `ollama:codegemma:2b` | Runs fast syntax checks, diff linting, dead-code scans, and basic regression sanity checks locally. |
| 10 | **Long-Context Regression QA** | Local Ollama QA | `ollama:qwen2.5:3b-64k` | Performs full-file (`bundle.js`) cross-reference reviews, state-flow tracing, and API schema checks locally. |
| 11 | **UX, Persona & Edge-Case QA** | Local Ollama QA | `ollama:gemma3:4b` | Reviews age-appropriate tone, quiz clarity, offline/no-API-key flows, and mobile edge cases locally. |

---

## 3. Standard Execution Workflow

1. **Plan & Scope** — Agent #1 (*Lead Orchestrator*) frames the task. Any architectural, storage, AI-payload, or payment change requires sign-off from Agent #2 (*System Architect*) and an ADR update in `Docs/02-Architecture/`.
2. **Build** — Agents #3–#6 implement changes in scoped slices, strictly adhering to `.agents/rules/security-pii.md`.
3. **Local QA Pass (Zero Cloud Leakage)** — Agents #9, #10, and #11 run locally via Ollama:
   - `codegemma:2b` verifies syntax and diff cleanliness.
   - `qwen2.5:3b-64k` checks cross-module impacts across the full `bundle.js` context.
   - `gemma3:4b` verifies user flows, copy quality, and failure/offline states.
4. **Security Audit Gate** — Agents #7 and #8 (`gemini-4-neon`) review every change touching student data, DOM rendering, file uploads, external APIs, or payment flows.
5. **Release** — Agent #6 (*Docs & Release Builder*) updates relevant docs and verifies zero secrets in git history or remote URLs before pushing.

---

## 4. Non-Negotiable Guardrails (Summary)

- **Strict Student PII Isolation**: Keep minor student data isolated by profile, strip image EXIF metadata via canvas re-encoding, never embed personal identifiers in share links or logs, and never send real student PII to external QA tools.
- **XSS DOM Sanitization**: Treat all user inputs, filenames, extracted PDF/DOCX text, URL parameters, and AI JSON outputs as untrusted. Use `textContent` or a centralized `escapeHtml()` sanitizer before any DOM insertion, and never interpolate untrusted strings into inline `onclick` attributes.
- **Hosted-Field PCI Payment Boundaries**: Any future billing or subscription feature MUST use PCI DSS SAQ-A hosted fields / hosted checkout iframes. Raw card data (PAN, CVV, expiry) must never touch DadWork JavaScript, DOM inputs, `localStorage`, or logs.
- **Secret Hygiene**: Never hardcode or commit API keys, GitHub PATs, or payment secrets. Always sanitize `.git/config` remote URLs.
