import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildSessionSummary,
  extractPendingItems,
  formatHarnessOutput,
} from '../scripts/lib/session-summary.mjs';
import { DEFAULT_CONFIG } from '../scripts/lib/config.mjs';

const kitRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hookScript = join(kitRoot, 'scripts', 'session-start.mjs');

test('extractPendingItems returns only unchecked items with line numbers', () => {
  const md = ['# P', '- [x] Done', '- [ ] Open A', 'plain text', '- [ ] Open B'].join('\n');
  assert.equal(extractPendingItems(md), '3:- [ ] Open A\n5:- [ ] Open B');
});

test('formatHarnessOutput produces correct contract for agy and claude', () => {
  const agyEmpty = JSON.parse(formatHarnessOutput('agy', ''));
  assert.deepEqual(agyEmpty, {});

  const agyFull = JSON.parse(formatHarnessOutput('agy', 'hello'));
  assert.equal(agyFull.injectSteps[0].systemMessage.systemMessage, 'hello');

  assert.equal(formatHarnessOutput('claude', ''), '');
  const claudeFull = JSON.parse(formatHarnessOutput('claude', 'hello'));
  assert.equal(claudeFull.hookSpecificOutput.hookEventName, 'SessionStart');
  assert.equal(claudeFull.hookSpecificOutput.additionalContext, 'hello');
});

test('buildSessionSummary includes metadata, handoff, pending items and optional rules', () => {
  const out = buildSessionSummary({
    config: { ...DEFAULT_CONFIG, name: 'demo', check: 'npm test', quirksDoc: 'docs/Q.md' },
    kitRoot: '/path/to/ai-kit',
    handoff: 'Estado OK',
    progress: '- [ ] Validar X',
    gitLog: 'abc1234 feat: init',
    universalRules: 'Regra 1',
  });
  assert.match(out, /demo/);
  assert.match(out, /check="npm test"/);
  assert.match(out, /quirks=docs\/Q\.md/);
  assert.match(out, /Estado OK/);
  assert.match(out, /1:- \[ \] Validar X/);
  assert.match(out, /Regra 1/);
});

test('session-start CLI injects for opted-in project on both harnesses and stays silent otherwise', () => {
  const optedIn = mkdtempSync(join(tmpdir(), 'ai-kit-in-'));
  const plain = mkdtempSync(join(tmpdir(), 'ai-kit-plain-'));
  try {
    mkdirSync(join(optedIn, 'docs'), { recursive: true });
    writeFileSync(join(optedIn, '.ai-kit.json'), JSON.stringify({ name: 'pilot', check: 'echo ok' }));
    writeFileSync(join(optedIn, 'docs', 'HANDOFF.md'), 'Pilot handoff body');
    writeFileSync(join(optedIn, 'docs', 'PROGRESS.md'), '- [ ] Pending task');

    const agyOut = execFileSync(process.execPath, [hookScript, '--harness', 'agy'], {
      input: JSON.stringify({ cwd: optedIn }),
      encoding: 'utf8',
    });
    const agyJson = JSON.parse(agyOut);
    assert.match(agyJson.injectSteps[0].systemMessage.systemMessage, /Pilot handoff body/);
    assert.doesNotMatch(agyJson.injectSteps[0].systemMessage.systemMessage, /ai-kit regras universais/);

    const claudeOut = execFileSync(process.execPath, [hookScript, '--harness', 'claude'], {
      input: JSON.stringify({ cwd: optedIn }),
      encoding: 'utf8',
    });
    const claudeJson = JSON.parse(claudeOut);
    assert.match(claudeJson.hookSpecificOutput.additionalContext, /Pilot handoff body/);
    assert.match(claudeJson.hookSpecificOutput.additionalContext, /ai-kit regras universais/);

    const plainAgy = execFileSync(process.execPath, [hookScript, '--harness', 'agy'], {
      input: JSON.stringify({ cwd: plain }),
      env: { ...process.env, AI_KIT_STATE_DIR: '' },
      encoding: 'utf8',
    });
    assert.deepEqual(JSON.parse(plainAgy), {});

    const plainClaude = execFileSync(process.execPath, [hookScript, '--harness', 'claude'], {
      input: JSON.stringify({ cwd: plain }),
      env: { ...process.env, AI_KIT_STATE_DIR: '' },
      encoding: 'utf8',
    });
    assert.equal(plainClaude, '');
  } finally {
    rmSync(optedIn, { recursive: true, force: true });
    rmSync(plain, { recursive: true, force: true });
  }
});

test('session-start CLI auto-syncs external stateRepo, injects external AGENTS.md without duplicating local one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ai-kit-ext-cli-'));
  try {
    const git = (cwd, args) =>
      execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

    // Bare state remote + two clones (pcA pushes update, pcB starts session and auto-syncs)
    const bare = join(dir, 'state.git');
    const stateA = join(dir, 'state-a');
    const stateB = join(dir, 'state-b');
    mkdirSync(bare, { recursive: true });
    git(bare, ['init', '--bare', '-b', 'main']);

    git(dir, ['clone', bare, stateA]);
    git(stateA, ['config', 'user.email', 't@e.com']);
    git(stateA, ['config', 'user.name', 'T']);
    const veredaStateA = join(stateA, 'projects', 'vereda');
    mkdirSync(join(veredaStateA, 'docs'), { recursive: true });
    writeFileSync(
      join(veredaStateA, '.ai-kit.json'),
      JSON.stringify({ name: 'vereda', check: 'npm test', remotes: ['github.com/org/vereda'] })
    );
    writeFileSync(join(veredaStateA, 'AGENTS.md'), 'Regra de dominio Vereda\n');
    writeFileSync(join(veredaStateA, 'docs', 'HANDOFF.md'), 'Handoff v1\n');
    writeFileSync(join(veredaStateA, 'docs', 'PROGRESS.md'), '- [ ] Tarefa externa\n');
    git(stateA, ['add', '.']);
    git(stateA, ['commit', '-m', 'docs(vereda): v1']);
    git(stateA, ['push', '-u', 'origin', 'main']);

    // Clone on PC B before PC A pushes v2
    git(dir, ['clone', bare, stateB]);
    git(stateB, ['config', 'user.email', 't@e.com']);
    git(stateB, ['config', 'user.name', 'T']);

    // PC A pushes v2
    writeFileSync(join(veredaStateA, 'docs', 'HANDOFF.md'), 'Handoff v2 atualizado no PC A\n');
    git(stateA, ['add', '.']);
    git(stateA, ['commit', '-m', 'docs(vereda): v2']);
    git(stateA, ['push']);

    // Target repo on PC B has zero ai-kit files, only git remote origin
    const veredaRepo = join(dir, 'vereda-checkout');
    mkdirSync(veredaRepo, { recursive: true });
    git(veredaRepo, ['init', '-b', 'main']);
    git(veredaRepo, ['remote', 'add', 'origin', 'https://github.com/org/vereda.git']);

    // Run SessionStart on PC B — should auto-pull v2 and inject external AGENTS.md with zero sync warning
    const agyOut = execFileSync(process.execPath, [hookScript, '--harness', 'agy'], {
      input: JSON.stringify({ cwd: veredaRepo }),
      env: { ...process.env, AI_KIT_STATE_DIR: stateB, AI_KIT_AUTO_SYNC: '1' },
      encoding: 'utf8',
    });
    const msg = JSON.parse(agyOut).injectSteps[0].systemMessage.systemMessage;
    assert.match(msg, /Handoff v2 atualizado no PC A/);
    assert.match(msg, /1:- \[ \] Tarefa externa/);
    assert.match(msg, /Regra de dominio Vereda/);
    assert.match(msg, /state=.*projects[\\/]vereda/);
    assert.doesNotMatch(msg, /Aviso sync:/);

    // If project already has a local AGENTS.md, external AGENTS.md must NOT be duplicated
    writeFileSync(join(veredaRepo, 'AGENTS.md'), 'Local AGENTS\n');
    const agyOut2 = execFileSync(process.execPath, [hookScript, '--harness', 'agy'], {
      input: JSON.stringify({ cwd: veredaRepo }),
      env: { ...process.env, AI_KIT_STATE_DIR: stateB, AI_KIT_AUTO_SYNC: '0' },
      encoding: 'utf8',
    });
    const msg2 = JSON.parse(agyOut2).injectSteps[0].systemMessage.systemMessage;
    assert.doesNotMatch(msg2, /Regra de dominio Vereda/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
