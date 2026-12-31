# ai-kit

<div>
    <img alt="GitHub commit activity" src="https://img.shields.io/github/commit-activity/t/guilhermevnbraga/ai-kit">
    <img alt="Último commit" src="https://img.shields.io/github/last-commit/guilhermevnbraga/ai-kit">
    <img alt="Tamanho do repositório" src="https://img.shields.io/github/repo-size/guilhermevnbraga/ai-kit">
    <img alt="Github contributors" src="https://img.shields.io/github/contributors/guilhermevnbraga/ai-kit">
    <img alt="GitHub top language" src="https://img.shields.io/github/languages/top/guilhermevnbraga/ai-kit">
</div>

## Sobre

O **ai-kit** é um plugin compartilhado de workflow para agentes de código, compatível com Antigravity e Claude Code. Ele mantém em um único repositório as regras, as skills e o hook de início de sessão, e cada projeto adota o kit com uma camada fina de configuração.

O estado de cada projeto (`HANDOFF.md` e `PROGRESS.md`) pode ficar no próprio repositório ou em um repositório Git separado, sincronizado entre computadores.

## Funcionalidades

- **Hook SessionStart:** injeta um resumo compacto do estado do projeto no início da sessão. Só age em projetos que têm `.ai-kit.json`, `docs/HANDOFF.md` ou registro no repositório de estado.
- **Skill `/handoff`:** salva o contexto antes de limpar a sessão, mantendo `HANDOFF.md` com até 6 KB e `PROGRESS.md` com linhas curtas, e arquiva o excesso.
- **Skill `/feature`:** pipeline para entregar uma funcionalidade ou correção, do desenho ao commit.
- **Skill `/kit-init`:** inicializa ou migra um projeto para o kit.
- **Skill `/kit-promote`:** leva para o kit uma melhoria validada em um projeto.
- **Estado externo:** guarda o estado fora do projeto em `ai-kit-state/projects/<slug>/`, identificado pelo `git remote origin`, com sincronização automática no início da sessão.
- **Regras universais:** `rules/AGENTS.md`, que pode ser sobrescrito por arquivos do próprio projeto.

## Tecnologias Utilizadas

- Node.js (módulos ES, sem dependências externas)
- Test runner nativo do Node

## Como Executar o Projeto localmente

### Pré-requisitos

- Node.js 18 ou superior
- Git

### Instalação

```bash
git clone https://github.com/guilhermevnbraga/ai-kit.git
cd ai-kit
node scripts/install.mjs
```

Opções do instalador: `--agy-only`, `--claude-only`, `--uninstall`, `--state-repo <dir>`, `--auto-sync` e `--no-auto-sync`.

### Adotar em um projeto

Com os arquivos no próprio projeto:

```bash
node scripts/init-project.mjs /caminho/do/projeto --name meu-app --check "npm test" --claude
```

Isso cria `.ai-kit.json`, `AGENTS.md` (e `CLAUDE.md` com `--claude`) e a pasta `docs/` com `HANDOFF.md`, `PROGRESS.md` e `archive/`.

Com o estado em um repositório externo:

```bash
node scripts/install.mjs --state-repo ~/projects/ai-kit-state
node scripts/init-project.mjs . --external --name meu-app --check "npm test"
```

### Testes

```bash
node scripts/check.mjs
```

Verifica a sintaxe dos scripts, a validade dos JSONs e os testes de `tests/`, e roda `agy plugin validate` e `claude plugin validate` quando estão no `PATH`.
