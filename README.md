# ai-kit

Núcleo compartilhado e versionado de workflow para agentes de IA (**Antigravity** + **Claude Code**): injeção econômica de contexto (`SessionStart`), protocolo `/handoff` + `PROGRESS.md` compacto, pipeline `/feature`, regras universais, estado externo multi-PC e evolução bidirecional (`/kit-promote`).

## Por que este formato

- **Uma fonte viva, zero cópia entre projetos:** este repo é registrado diretamente no Antigravity (`~/.gemini/config/plugins.json`) e linkado via junction/symlink no Claude Code (`~/.claude/skills/ai-kit`).
- **Opt-in seguro:** o hook `SessionStart` só injeta contexto em projetos com `.ai-kit.json`, `docs/HANDOFF.md` (sem hook legado) ou registrados no repo externo de estado. Em outros repos, fica inerte.
- **Precedência local:** qualquer skill ou regra no workspace do projeto (`.agents/` ou `.claude/`) sobrescreve o core sem quebrar outros projetos.

## Instalação (uma vez por máquina)

```bash
node scripts/install.mjs [--state-repo /caminho/para/ai-kit-state]
```

Opções: `--agy-only`, `--claude-only`, `--uninstall`, `--state-repo <dir>`, `--auto-sync` (padrão), `--no-auto-sync`.

## Adotar em um projeto (camada fina)

### Modo local (arquivos no git do projeto)

```bash
node scripts/init-project.mjs /caminho/do/projeto --name meu-app --check "npm test" --claude
```

Cria apenas a camada específica do projeto:
- `.ai-kit.json` — configuração mínima (`check`, `quirksDoc`, `noFullRead`, limites).
- `AGENTS.md` (e `CLAUDE.md` apontando `@AGENTS.md` com `--claude`) — **somente** domínio, stack e QA local.
- `docs/HANDOFF.md`, `docs/PROGRESS.md`, `docs/archive/`.

### Modo externo (fora do git do projeto, sincronizado entre PCs)

Ideal para projetos de time/cliente onde você não quer commitar arquivos do `ai-kit` no repo do projeto. O estado vive em um **repositório Git privado** (`ai-kit-state/projects/<slug>/`) configurado em `~/.ai-kit/config.json` (ou env `AI_KIT_STATE_DIR`):

```bash
# 1. Uma vez por máquina (aponta para o clone do seu repo privado de estado)
node scripts/install.mjs --state-repo ~/projects/ai-kit-state

# 2. Dentro do projeto (cria tudo no ai-kit-state e registra o git remote normalizado)
node scripts/init-project.mjs . --external --name vereda --check "npm test"
```

- **Auto-sync ligado por padrão:** ao abrir sessão em projeto sem `.ai-kit.json` local, o `SessionStart` executa sync leve (`fetch` + `ff-only` / `rebase` limpo com abort em conflito, timeout 5s, não-interativo) no `ai-kit-state` antes de ler o estado — sem gastar tokens extras.
- **Zero arquivos no projeto:** identificação automática via `git remote origin` normalizado (funciona entre Windows, Linux e macOS).
- **Sem duplicação de tokens:** `AGENTS.md` externo só é injetado quando o projeto não tem `AGENTS.md` local.
- `/handoff` usa `node scripts/sync-state.mjs` para commitar e dar `push` direto no `ai-kit-state`.

## Evoluindo o kit junto com os projetos

1. **Experimente localmente:** crie ou ajuste um override no projeto se quiser testar uma variação.
2. **Promova para o core (`/kit-promote`):** validou que serve para todos? A skill move a melhoria para este repo, garante retrocompatibilidade (defaults em `scripts/lib/config.mjs`), roda `node scripts/check.mjs`, commita aqui e limpa o duplicado no projeto.

## Verificação

```bash
node scripts/check.mjs
```

Valida sintaxe JS, todos os JSONs, testes unitários (`tests/*.test.mjs`) e executa `agy plugin validate` e `claude plugin validate` quando disponíveis no `PATH`.
