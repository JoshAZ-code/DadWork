---
name: dadwork-release-gate
description: Pre-commit and pre-deploy verification gate for DadWork App ensuring Local QA PASS, independent Security Audit PASS, and zero leaked secrets.
---

# DadWork Pre-Deploy Release Gate

Execute this checklist before any commit is pushed to GitHub / GitHub Pages (`https://joshaz-code.github.io/DadWork/`).

## 1. Gate Verification
- [ ] **Local Ollama QA (`dadwork-local-qa`)**: `codegemma:2b`, `qwen2.5:3b-64k`, and `gemma3:4b` all returned `PASS` (or resolved `WARN`s).
- [ ] **Privacy & PII Audit (`privacy-pii-auditor`, `gemini-4-neon`)**: Returned `PASS` for changes touching student data, uploads, exports, or share links.
- [ ] **AppSec & PCI Audit (`appsec-pci-auditor`, `gemini-4-neon`)**: Returned `PASS` for changes touching DOM rendering, CDN scripts, or payment flows.

## 2. Secret & Token Hygiene Scan
Run a workspace scan to confirm zero hardcoded Gemini keys (`AIzaSy`), GitHub PATs (`ghp_`, `github_pat_`), or payment secrets exist in tracked files or `.git/config`:

```bash
grep -rnE "AIzaSy|ghp_|github_pat_|sk_live_|pk_live_" . --exclude-dir=.git
git remote -v
```

- If `.git/config` contains an embedded token, immediately reset it:
  ```bash
  git remote set-url origin "https://github.com/JoshAZ-code/DadWork.git"
  ```

## 3. Engineering Log & Push
- Record QA and Audit verdicts in `Docs/03-Engineering-Logs/`.
- Commit scoped changes and push to `origin main`, then verify `git remote -v` shows the clean HTTPS URL without credentials.
