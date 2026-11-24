import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  commitAndPushStateRepo,
  loadUserConfig,
  normalizeGitRemote,
  resolveExternalStateDir,
  saveUserConfig,
  slugifyProjectName,
  syncStateRepo,
} from '../scripts/lib/state.mjs';

const kitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const initScript = join(kitRoot, 'scripts', 'init-project.mjs');

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'ai-kit-state-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function initGitRepo(dir) {
  git(dir, ['init', '-b', 'main']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test User']);
}

function setupBareAndTwoClones(root) {
  const bare = join(root, 'remote.git');
  const pcA = join(root, 'pc-a');
  const pcB = join(root, 'pc-b');
  mkdirSync(bare, { recursive: true });
  git(bare, ['init', '--bare', '-b', 'main']);

  git(root, ['clone', bare, pcA]);
  git(pcA, ['config', 'user.email', 'test@example.com']);
  git(pcA, ['config', 'user.name', 'Test User']);
  writeFileSync(join(pcA, 'README.md'), 'init\n');
  git(pcA, ['add', 'README.md']);
  git(pcA, ['commit', '-m', 'chore: init']);
  git(pcA, ['push', '-u', 'origin', 'main']);

  git(root, ['clone', bare, pcB]);
  git(pcB, ['config', 'user.email', 'test@example.com']);
  git(pcB, ['config', 'user.name', 'Test User']);

  return { bare, pcA, pcB };
}

test('normalizeGitRemote canonicalizes SSH, HTTPS, ports, .git and casing identically', () => {
  const expected = 'github.com/org/vereda';
  for (const url of [
    'git@github.com:org/vereda.git',
    'https://github.com/org/vereda.git',
    'https://user@github.com/Org/Vereda/',
    'ssh://git@github.com:22/org/vereda.git',
    'git://github.com/org/vereda',
  ]) {
    assert.equal(normalizeGitRemote(url), expected, `failed for ${url}`);
  }
  assert.equal(normalizeGitRemote(''), null);
  assert.equal(normalizeGitRemote(null), null);
});

test('slugifyProjectName produces safe lowercase slugs', () => {
  assert.equal(slugifyProjectName('Meu Projeto (Vereda)'), 'meu-projeto-vereda');
});

test('loadUserConfig and saveUserConfig respect defaults (autoSync=true) and env overrides', () => {
  withTempDir((dir) => {
    const cfgPath = join(dir, 'config.json');
    const statePath = join(dir, 'state-repo');

    const empty = loadUserConfig({ configPath: cfgPath, env: {} });
    assert.equal(empty.stateRepo, null);
    assert.equal(empty.autoSync, true);

    saveUserConfig({ stateRepo: statePath }, { configPath: cfgPath });
    const loaded = loadUserConfig({ configPath: cfgPath, env: {} });
    assert.equal(loaded.stateRepo, resolve(statePath));
    assert.equal(loaded.autoSync, true);

    const overridden = loadUserConfig({
      configPath: cfgPath,
      env: { AI_KIT_STATE_DIR: join(dir, 'other'), AI_KIT_AUTO_SYNC: '0' },
    });
    assert.equal(overridden.stateRepo, resolve(dir, 'other'));
    assert.equal(overridden.autoSync, false);
  });
});

test('resolveExternalStateDir matches by normalized remote across different folder names and avoids false positives', () => {
  withTempDir((dir) => {
    const stateRepo = join(stateRepoDir(dir));
    const veredaState = join(stateRepo, 'projects', 'vereda');
    mkdirSync(join(veredaState, 'docs'), { recursive: true });
    writeFileSync(
      join(veredaState, '.ai-kit.json'),
      JSON.stringify({ name: 'vereda', remotes: ['git@github.com:org/vereda.git'] })
    );

    const renamedCheckout = join(dir, 'work-vereda-copy');
    mkdirSync(renamedCheckout, { recursive: true });
    const matched = resolveExternalStateDir(renamedCheckout, stateRepo, {
      remoteUrl: 'https://github.com/ORG/vereda/',
    });
    assert.ok(matched);
    assert.equal(matched.stateDir, veredaState);
    assert.equal(matched.matchedBy, 'remote');

    // Different repo with same basename must NOT falsely match an entry with explicit remotes
    const unrelatedVereda = join(dir, 'other', 'vereda');
    mkdirSync(unrelatedVereda, { recursive: true });
    const noMatch = resolveExternalStateDir(unrelatedVereda, stateRepo, {
      remoteUrl: 'https://github.com/someone-else/vereda.git',
    });
    assert.equal(noMatch, null);

    // Entry without explicit remotes matches safely by folder basename
    const localOnlyState = join(stateRepo, 'projects', 'scratch-app');
    mkdirSync(localOnlyState, { recursive: true });
    writeFileSync(join(localOnlyState, '.ai-kit.json'), JSON.stringify({ name: 'scratch-app' }));
    const scratchProj = join(dir, 'scratch-app');
    mkdirSync(scratchProj, { recursive: true });
    const nameMatch = resolveExternalStateDir(scratchProj, stateRepo, { remoteUrl: null });
    assert.ok(nameMatch);
    assert.equal(nameMatch.matchedBy, 'name');
    assert.equal(nameMatch.stateDir, localOnlyState);
  });
});

function stateRepoDir(base) {
  return join(base, 'ai-kit-state');
}

test('syncStateRepo fast-forwards, cleanly rebases non-conflicting divergence, and aborts cleanly on conflict', () => {
  withTempDir((dir) => {
    const { pcA, pcB } = setupBareAndTwoClones(dir);

    // 1. Up-to-date
    const r0 = syncStateRepo(pcB);
    assert.equal(r0.ok, true);
    assert.equal(r0.status, 'up-to-date');
    assert.equal(r0.warning, null);

    // 2. Fast-forward update
    mkdirSync(join(pcA, 'projects', 'vereda'), { recursive: true });
    writeFileSync(join(pcA, 'projects', 'vereda', 'HANDOFF.md'), 'from PC A\n');
    git(pcA, ['add', '.']);
    git(pcA, ['commit', '-m', 'docs(vereda): handoff from A']);
    git(pcA, ['push']);

    const r1 = syncStateRepo(pcB);
    assert.equal(r1.ok, true);
    assert.equal(r1.status, 'updated');
    assert.equal(r1.warning, null);
    assert.equal(readFileSync(join(pcB, 'projects', 'vereda', 'HANDOFF.md'), 'utf8'), 'from PC A\n');

    // 3. Non-conflicting divergence (PC A edits proj-a, PC B edits proj-b locally) -> auto rebase
    mkdirSync(join(pcA, 'projects', 'proj-a'), { recursive: true });
    writeFileSync(join(pcA, 'projects', 'proj-a', 'HANDOFF.md'), 'A update\n');
    git(pcA, ['add', '.']);
    git(pcA, ['commit', '-m', 'docs(proj-a): update']);
    git(pcA, ['push']);

    mkdirSync(join(pcB, 'projects', 'proj-b'), { recursive: true });
    writeFileSync(join(pcB, 'projects', 'proj-b', 'HANDOFF.md'), 'B update\n');
    git(pcB, ['add', '.']);
    git(pcB, ['commit', '-m', 'docs(proj-b): update']);

    const r2 = syncStateRepo(pcB);
    assert.equal(r2.ok, true);
    assert.equal(r2.status, 'rebased');
    assert.equal(r2.warning, null);
    assert.equal(readFileSync(join(pcB, 'projects', 'proj-a', 'HANDOFF.md'), 'utf8'), 'A update\n');
    assert.equal(readFileSync(join(pcB, 'projects', 'proj-b', 'HANDOFF.md'), 'utf8'), 'B update\n');
    git(pcB, ['push']);
    git(pcA, ['pull', '--ff-only']);

    // 4. Conflicting divergence on same file -> aborts cleanly and warns
    writeFileSync(join(pcA, 'projects', 'vereda', 'HANDOFF.md'), 'conflict A\n');
    git(pcA, ['add', '.']);
    git(pcA, ['commit', '-m', 'docs(vereda): conflict A']);
    git(pcA, ['push']);

    writeFileSync(join(pcB, 'projects', 'vereda', 'HANDOFF.md'), 'conflict B\n');
    git(pcB, ['add', '.']);
    git(pcB, ['commit', '-m', 'docs(vereda): conflict B']);

    const r3 = syncStateRepo(pcB);
    assert.equal(r3.ok, false);
    assert.equal(r3.status, 'conflict');
    assert.match(r3.warning, /conflito/);
    // Working tree must remain clean (rebase aborted)
    assert.equal(git(pcB, ['status', '--porcelain']), '');

    // 5. Dirty working tree skips pull safely
    writeFileSync(join(pcB, 'projects', 'vereda', 'HANDOFF.md'), 'dirty local\n');
    const r4 = syncStateRepo(pcB);
    assert.equal(r4.ok, true);
    assert.equal(r4.status, 'dirty');
    assert.match(r4.warning, /não commitadas/);
  });
});

test('commitAndPushStateRepo commits scoped files, syncs, and pushes to remote', () => {
  withTempDir((dir) => {
    const { pcA, pcB } = setupBareAndTwoClones(dir);
    const veredaDir = join(pcA, 'projects', 'vereda');
    mkdirSync(veredaDir, { recursive: true });
    writeFileSync(join(veredaDir, 'HANDOFF.md'), 'pushed handoff\n');

    const res = commitAndPushStateRepo(pcA, {
      scope: veredaDir,
      message: 'docs(vereda): update session handoff',
      push: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.committed, true);
    assert.equal(res.pushed, true);

    const synced = syncStateRepo(pcB);
    assert.equal(synced.ok, true);
    assert.equal(readFileSync(join(pcB, 'projects', 'vereda', 'HANDOFF.md'), 'utf8'), 'pushed handoff\n');
  });
});

test('init-project.mjs --external creates state inside stateRepo with normalized remote and touches zero files in target repo', () => {
  withTempDir((dir) => {
    const projectDir = join(dir, 'vereda');
    const stateRepo = join(dir, 'ai-kit-state');
    mkdirSync(projectDir, { recursive: true });
    mkdirSync(stateRepo, { recursive: true });
    initGitRepo(projectDir);
    git(projectDir, ['remote', 'add', 'origin', 'git@github.com:org/vereda.git']);

    execFileSync(
      process.execPath,
      [initScript, projectDir, '--external', '--state-repo', stateRepo, '--name', 'vereda', '--check', 'npm test'],
      { encoding: 'utf8' }
    );

    // Zero files created in projectDir
    assert.equal(existsSync(join(projectDir, '.ai-kit.json')), false);
    assert.equal(existsSync(join(projectDir, 'AGENTS.md')), false);
    assert.equal(existsSync(join(projectDir, 'docs')), false);

    // State scaffold created in stateRepo/projects/vereda
    const extDir = join(stateRepo, 'projects', 'vereda');
    const cfg = JSON.parse(readFileSync(join(extDir, '.ai-kit.json'), 'utf8'));
    assert.equal(cfg.name, 'vereda');
    assert.equal(cfg.check, 'npm test');
    assert.deepEqual(cfg.remotes, ['github.com/org/vereda']);
    assert.equal(existsSync(join(extDir, 'AGENTS.md')), true);
    assert.equal(existsSync(join(extDir, 'docs', 'HANDOFF.md')), true);
    assert.equal(existsSync(join(extDir, 'docs', 'PROGRESS.md')), true);
    assert.equal(existsSync(join(extDir, 'CLAUDE.md')), false);
  });
});
