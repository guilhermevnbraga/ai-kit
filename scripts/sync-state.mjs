#!/usr/bin/env node
/**
 * Syncs (pulls) or commits+pushes the external ai-kit state repository.
 *
 * Usage:
 *   node scripts/sync-state.mjs [--repo <path>]
 *   node scripts/sync-state.mjs [--repo <path>] [--scope <dir>] --commit "docs(vereda): update handoff" [--push]
 */
import { commitAndPushStateRepo, loadUserConfig, syncStateRepo } from './lib/state.mjs';

function parseArgs(argv) {
  const opts = { repo: null, scope: null, commit: null, push: false, timeoutMs: 8000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--repo' && argv[i + 1]) opts.repo = argv[++i];
    else if (a === '--scope' && argv[i + 1]) opts.scope = argv[++i];
    else if (a === '--commit' && argv[i + 1]) opts.commit = argv[++i];
    else if (a === '--push') opts.push = true;
    else if (a === '--timeout' && argv[i + 1]) opts.timeoutMs = Number(argv[++i]) || opts.timeoutMs;
  }
  return opts;
}

const opts = parseArgs(process.argv.slice(2));
const userConfig = loadUserConfig();
const repo = opts.repo || userConfig.stateRepo;

if (!repo) {
  console.error('FAIL  no stateRepo configured (pass --repo or run install.mjs --state-repo <dir>)');
  process.exit(1);
}

if (opts.commit) {
  const res = commitAndPushStateRepo(repo, {
    scope: opts.scope,
    message: opts.commit,
    push: opts.push,
    timeoutMs: opts.timeoutMs,
  });
  if (!res.ok) {
    console.error(`FAIL  ${res.status}: ${res.message || 'unknown error'}`);
    process.exit(1);
  }
  console.log(`ok    ${res.status} (committed=${res.committed}, pushed=${res.pushed})`);
} else {
  const res = syncStateRepo(repo, { timeoutMs: opts.timeoutMs });
  if (!res.ok) {
    console.error(`WARN  ${res.status}: ${res.warning}`);
    process.exit(1);
  }
  console.log(`ok    ${res.status}${res.warning ? ` (${res.warning})` : ''}`);
}
