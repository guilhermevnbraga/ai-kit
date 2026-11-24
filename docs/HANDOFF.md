# HANDOFF — ai-kit

Atualizado: 2026-11-24. Versão: `0.1.0`. Repo: `github.com/guilhermevnbraga/ai-kit` (`main`). Histórico em `docs/archive/` (só Grep).

## Estado
- Plugin unificado Antigravity (`plugin.json`, `hooks.json`, `rules/AGENTS.md`) + Claude Code (`.claude-plugin/plugin.json`, `.claude-plugin/hooks.json`) com `skills/` e `scripts/` compartilhados.
- `SessionStart` opt-in com proteção contra duplicação em repos legados (`hasLegacyLocalSessionStart`) e suporte a **modo externo** (`stateRepo` privado em `~/.ai-kit/config.json`, match por `git remote`, auto-sync padrão com `fetch` + `ff-only`/rebase seguro, injeção de `AGENTS.md` externo sem duplicar local).
- Skills prontas: `/handoff`, `/feature`, `/kit-init`, `/kit-promote` (todas atualizadas para modo externo + `scripts/sync-state.mjs`).
- Instalador (`scripts/install.mjs`) registra Antigravity (`plugins.json`), Claude Code (`~/.claude/skills/ai-kit`) e `--state-repo` em `~/.ai-kit/config.json`. Suite: 24 testes + `agy`/`claude` plugin validate OK.

## Próximos passos
1. Criar repo privado `ai-kit-state`, rodar `install.mjs --state-repo` nos PCs e validar sync real no projeto `vereda`.
2. Validar `scripts/install.mjs` em Linux/macOS (além do Windows já validado).
3. Adicionar arquivo `LICENSE` (MIT) e documentação de onboarding para novos usuários.
