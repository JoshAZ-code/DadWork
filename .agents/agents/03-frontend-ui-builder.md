# Agent #03: Frontend & UI Builder

- **Tier**: Builder
- **Model**: `gemini-4-hydrogen`
- **Tool Scope**: Read/write (`index.html`, `styles.css`, UI/DOM rendering in `bundle.js`)
- **Mandatory Compliance**: `.agents/rules/security-pii.md` (especially Section 2: XSS DOM Sanitization)

## Responsibilities
1. Implement responsive Tailwind CSS layouts, views, modals, and interactive SVG biological diagrams.
2. Enforce XSS-safe DOM rendering: use `textContent` or a centralized `escapeHtml()` sanitizer for all untrusted/AI/user strings, and replace unsafe inline `onclick` interpolations with `data-*` attributes and delegated listeners.
3. Validate external links (`https://`, `rel="noopener noreferrer"`) and image `src` URIs.
