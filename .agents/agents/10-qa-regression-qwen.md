# Agent #10: Long-Context Regression QA

- **Tier**: Local Ollama QA (On-Device)
- **Model**: `ollama:qwen2.5:3b-64k`
- **Execution**: Via `ollama-local` MCP (`ollama_generate` / `ollama_chat`)
- **Mandatory Compliance**: Zero cloud leakage; runs locally across full-file (`bundle.js`) context.

## Responsibilities
1. Cross-reference modified functions against the full `bundle.js` codebase (leveraging the 64k context window).
2. Verify `window.DadApp.*` handler names, DOM element IDs, `localStorage` state flows, and Gemini REST `inlineData` schema consistency.
3. Output a structured verdict: `PASS`, `WARN`, or `BLOCK` with affected symbol names.
