#!/usr/bin/env node
/**
 * Initializes the thin project layer for ai-kit (.ai-kit.json, docs/HANDOFF.md,
 * docs/PROGRESS.md, docs/archive/.gitkeep, and optional AGENTS.md / CLAUDE.md stub).
 * With --external, writes everything into <stateRepo>/projects/<slug>/ instead of
 * touching the target repository's git tree, and registers the normalized git remote.
 * Non-destructive: never overwrites existing files unless --force is passed.
 *
 * Usage:
 *   node scripts/init-project.mjs <targetDir> [--name my-proj] [--check "npm test"] [--quirks docs/QUIRKS.md] [--claude] [--force]
 *   node scripts/init-project.mjs <targetDir> --external [--state-repo <dir>] [--slug my-proj] [--name my-proj] [--check "npm test"] [--force]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  getGitRemoteUrl,
  loadUserConfig,
  normalizeGitRemote,
  slugifyProjectName,
} from './lib/state.mjs';

function parseArgs(argv) {
  const opts = {
    target: '.',
    name: null,
    check: null,
    quirks: null,
    claude: false,
    force: false,
    external: false,
    stateRepo: null,
    slug: null,
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--name' && argv[i + 1]) opts.name = argv[++i];
    else if (a === '--check' && argv[i + 1]) opts.check = argv[++i];
    else if (a === '--quirks' && argv[i + 1]) opts.quirks = argv[++i];
    else if (a === '--state-repo' && argv[i + 1]) opts.stateRepo = argv[++i];
    else if (a === '--slug' && argv[i + 1]) opts.slug = argv[++i];
    else if (a === '--claude') opts.claude = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--external') opts.external = true;
    else if (!a.startsWith('-')) positional.push(a);
  }
  if (positional[0]) opts.target = positional[0];
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const projectRoot = resolve(opts.target);
const projectName = opts.name || basename(projectRoot);
const today = new Date().toISOString().slice(0, 10);

let writeRoot = projectRoot;
let detectedRemote = null;
let resolvedStateRepo = null;

if (opts.external) {
  const userConfig = loadUserConfig();
  resolvedStateRepo = opts.stateRepo ? resolve(opts.stateRepo) : userConfig.stateRepo;
  if (!resolvedStateRepo) {
    console.error(
      'FAIL  --external requer um repo de estado configurado (use --state-repo <dir> ou rode install.mjs --state-repo <dir>).'
    );
    process.exit(1);
  }
  const slug = opts.slug ? slugifyProjectName(opts.slug) : slugifyProjectName(projectName);
  writeRoot = join(resolvedStateRepo, 'projects', slug);
  detectedRemote = normalizeGitRemote(getGitRemoteUrl(projectRoot));
  mkdirSync(writeRoot, { recursive: true });
}

function writeIfMissing(relPath, content) {
  const full = join(writeRoot, relPath);
  if (existsSync(full) && !opts.force) {
    console.log(`skip  ${relPath} (exists)`);
    return;
  }
  mkdirSync(resolve(full, '..'), { recursive: true });
  writeFileSync(full, content, 'utf8');
  console.log(`write ${relPath}`);
}

const noFullRead = ['docs/HANDOFF.md', 'docs/PROGRESS.md'];
const aiKitJson = {
  version: 1,
  name: projectName,
  ...(opts.external ? { remotes: detectedRemote ? [detectedRemote] : [] } : {}),
  check: opts.check,
  handoff: 'docs/HANDOFF.md',
  progress: 'docs/PROGRESS.md',
  archiveDir: 'docs/archive',
  quirksDoc: opts.quirks,
  noFullRead,
  maxProgressLine: 190,
  maxHandoffKb: 6,
};

writeIfMissing('.ai-kit.json', JSON.stringify(aiKitJson, null, 2) + '\n');
writeIfMissing('docs/archive/.gitkeep', '');
writeIfMissing(
  'docs/HANDOFF.md',
  `# HANDOFF — ${projectName}\n\nAtualizado: ${today}. Histórico em \`docs/archive/\` (só Grep).\n\n## Estado\n- Projeto inicializado com \`ai-kit\`${opts.external ? ' (modo externo)' : ''}.\n\n## Próximos passos\n1. Preencher domínio e arquitetura em \`AGENTS.md\`${!opts.external && opts.claude ? ' / `CLAUDE.md`' : ''}.\n2. Configurar o comando \`check\` em \`.ai-kit.json\`.\n`
);
writeIfMissing(
  'docs/PROGRESS.md',
  `# PROGRESS — ${projectName}\n\nUma linha por item (≤ 190 chars). Marque \`[x]\` só após validação real.\n\n## Pendências\n- [ ] Configurar stack, regras de domínio e comando de verificação do projeto.\n`
);

const domainStub = `# ${projectName}\n\n> Regras universais (comunicação, economia de tokens, verificação honesta, git e handoff) vêm do plugin \`ai-kit\`. Este arquivo guarda **apenas** o que é específico deste projeto.\n\n## Arquitetura e stack\n- (Descrever módulos principais, stack e convenções locais)\n\n## Verificação e QA\n- Check local: \`${opts.check || '(definir em .ai-kit.json)'}\`\n${opts.quirks ? `- Armadilhas de ambiente/MCP: \`${opts.quirks}\` (leia antes de usar).\n` : ''}- QA específico do projeto: (descrever como validar em ambiente real)\n`;

writeIfMissing('AGENTS.md', domainStub);
if (opts.claude && !opts.external) {
  writeIfMissing('CLAUDE.md', `@AGENTS.md\n`);
}

if (opts.external) {
  console.log(`mode  external -> ${writeRoot}`);
  console.log(`match ${detectedRemote ? `remote=${detectedRemote}` : `name=${basename(projectRoot)} (sem git remote)`}`);
  if (!existsSync(join(resolvedStateRepo, '.git'))) {
    console.log(`hint  inicialize git e conecte um remote privado em ${resolvedStateRepo} para sincronizar entre PCs.`);
  }
}
