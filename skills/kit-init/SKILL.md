---
name: kit-init
description: >-
  Inicializa a camada fina do ai-kit num projeto novo ou migra um projeto existente
  (.ai-kit.json, docs/HANDOFF.md, docs/PROGRESS.md, docs/archive e AGENTS.md/CLAUDE.md enxuto).
  Use quando o usuário quiser adotar o ai-kit num repositório.
---

# /kit-init — adotar ai-kit no projeto atual

Meta: configurar a camada fina do projeto sem duplicar regras, scripts ou skills universais que já vivem no plugin `ai-kit`.

1. **Inspecione o projeto (rápido):** identifique stack, comando de verificação/testes (`check`), se há doc de armadilhas (`quirksDoc`), docs grandes para `noFullRead`, se o projeto usa Antigravity, Claude Code ou ambos, e se os arquivos do `ai-kit` podem ficar no git do projeto (**modo local**) ou precisam ficar fora do git dele (**modo externo**, ex.: repo de time/cliente sincronizado via `ai-kit-state`).
2. **Crie a camada fina** rodando o script do kit (ele nunca sobrescreve arquivos existentes sem `--force`):
   - **Modo local (no git do projeto):**
     `node "<kit>/scripts/init-project.mjs" . --name "<nome>" --check "<cmd>" [--quirks "<path>"] [--claude]`
   - **Modo externo (fora do git do projeto, sincronizado via `stateRepo` privado):**
     `node "<kit>/scripts/init-project.mjs" . --external --name "<nome>" --check "<cmd>" [--quirks "<path>"]`
     *(Requer `stateRepo` configurado via `node "<kit>/scripts/install.mjs" --state-repo <dir>` ou `--state-repo <dir>`.)*
3. **Ajuste `.ai-kit.json`:** preencha `noFullRead` com quaisquer docs grandes do projeto (ex.: specs longas, guias de arquitetura) e confirme `check`, `quirksDoc` e (no modo externo) `remotes`.
4. **Enxugue `AGENTS.md` / `CLAUDE.md`:** mantenha no projeto (ou na pasta externa) **apenas** domínio, arquitetura, stack, QA específico e exceções. Remova duplicação das regras universais — o `ai-kit` já fornece isso.
   - No modo local com ambos os harnesses, mantenha `AGENTS.md` como fonte única e `CLAUDE.md` apontando `@AGENTS.md`. No modo externo, só `AGENTS.md` é necessário (o `SessionStart` injeta para ambos os harnesses).
5. **Migração de hooks/scripts legados (se existirem):**
   - Se o projeto já tinha `SessionStart` local (`.agents/hooks.json` ou `.claude/settings.json`) ou cópias locais de `compact-progress` / `handoff`, remova apenas o que agora é idêntico ao `ai-kit` — mantenha overrides/skills realmente específicos do projeto.
6. **Valide o hook:** teste simulando `SessionStart`:
   `node "<kit>/scripts/session-start.mjs" --harness agy --cwd .`
   (e `--harness claude` se usar Claude Code) e confirme que o resumo sai compacto e sem duplicação.
7. **Relate em 3–4 linhas** o que foi criado/migrado e sugira commitar a configuração (no repo do projeto ou no `stateRepo`, conforme o modo).
