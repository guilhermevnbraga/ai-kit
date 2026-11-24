import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';

export const DEFAULT_USER_CONFIG = Object.freeze({
  stateRepo: null,
  autoSync: true,
  syncTimeoutMs: 5000,
});

export function getUserConfigPath(env = process.env) {
  if (env.AI_KIT_USER_CONFIG) return resolve(env.AI_KIT_USER_CONFIG);
  return join(homedir(), '.ai-kit', 'config.json');
}

function parseBoolEnv(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const s = String(val).trim().toLowerCase();
  if (s === '0' || s === 'false' || s === 'no' || s === 'off') return false;
  if (s === '1' || s === 'true' || s === 'yes' || s === 'on') return true;
  return undefined;
}

export function loadUserConfig({ configPath, env = process.env } = {}) {
  const path = configPath ? resolve(configPath) : getUserConfigPath(env);
  let fileCfg = {};
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (parsed && typeof parsed === 'object') fileCfg = parsed;
    } catch {
      fileCfg = {};
    }
  }

  let stateRepo = typeof fileCfg.stateRepo === 'string' && fileCfg.stateRepo.trim()
    ? resolve(fileCfg.stateRepo.trim())
    : null;

  if (Object.prototype.hasOwnProperty.call(env, 'AI_KIT_STATE_DIR')) {
    const envDir = (env.AI_KIT_STATE_DIR || '').trim();
    stateRepo = envDir ? resolve(envDir) : null;
  }

  let autoSync = typeof fileCfg.autoSync === 'boolean' ? fileCfg.autoSync : DEFAULT_USER_CONFIG.autoSync;
  const envAuto = parseBoolEnv(env.AI_KIT_AUTO_SYNC);
  if (envAuto !== undefined) autoSync = envAuto;

  const syncTimeoutMs =
    typeof fileCfg.syncTimeoutMs === 'number' && fileCfg.syncTimeoutMs > 0
      ? fileCfg.syncTimeoutMs
      : DEFAULT_USER_CONFIG.syncTimeoutMs;

  return { stateRepo, autoSync, syncTimeoutMs, configPath: path };
}

export function saveUserConfig(patch = {}, { configPath, env = process.env } = {}) {
  const path = configPath ? resolve(configPath) : getUserConfigPath(env);
  let existing = {};
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (parsed && typeof parsed === 'object') existing = parsed;
    } catch {
      existing = {};
    }
  }

  const next = { ...existing };
  if (Object.prototype.hasOwnProperty.call(patch, 'stateRepo')) {
    next.stateRepo = patch.stateRepo ? resolve(patch.stateRepo) : null;
  }
  if (typeof patch.autoSync === 'boolean') {
    next.autoSync = patch.autoSync;
  }
  if (typeof patch.syncTimeoutMs === 'number' && patch.syncTimeoutMs > 0) {
    next.syncTimeoutMs = patch.syncTimeoutMs;
  }

  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return { configPath: path, config: next };
}

/**
 * Normalizes any Git remote URL (SSH, HTTPS, ssh://, with or without .git / user / port)
 * into a canonical lowercase "host/org/repo" identifier for cross-OS matching.
 */
export function normalizeGitRemote(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  let cleaned = trimmed.replace(/\\/g, '/').replace(/\/+$/, '').replace(/\.git$/i, '');

  // SCP-like SSH syntax: git@github.com:org/repo
  const scpMatch = cleaned.match(/^(?:[^@/\s]+@)?([^:/\s]+):(.+)$/);
  if (scpMatch && !cleaned.includes('://')) {
    const host = scpMatch[1].toLowerCase();
    const path = scpMatch[2].replace(/^\/+/, '').toLowerCase();
    return path ? `${host}/${path}` : null;
  }

  // Standard URL syntax: https://, http://, ssh://, git://
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(cleaned)) {
    try {
      const parsed = new URL(cleaned);
      const host = parsed.hostname.toLowerCase();
      const path = parsed.pathname.replace(/^\/+/, '').toLowerCase();
      if (parsed.protocol === 'file:') {
        return path ? `file/${path}` : null;
      }
      return host && path ? `${host}/${path}` : null;
    } catch {
      return null;
    }
  }

  return cleaned.replace(/^\/+/, '').toLowerCase() || null;
}

export function slugifyProjectName(name) {
  return String(name || 'project')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'project';
}

function runGit(cwd, args, { timeout = 5000, nonInteractive = false } = {}) {
  const env = nonInteractive
    ? {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes -o ConnectTimeout=4',
      }
    : process.env;
  try {
    const out = execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, out: out.trim(), err: '' };
  } catch (err) {
    return {
      ok: false,
      out: (err.stdout || '').toString().trim(),
      err: (err.stderr || err.message || '').toString().trim(),
      timedOut: err.killed === true || err.code === 'ETIMEDOUT',
    };
  }
}

export function getGitRemoteUrl(projectRoot) {
  if (!projectRoot || !existsSync(projectRoot)) return null;
  const origin = runGit(projectRoot, ['remote', 'get-url', 'origin'], { timeout: 2000 });
  if (origin.ok && origin.out) return origin.out;

  const remotes = runGit(projectRoot, ['remote'], { timeout: 2000 });
  if (!remotes.ok || !remotes.out) return null;
  const first = remotes.out.split(/\r?\n/)[0]?.trim();
  if (!first) return null;
  const firstUrl = runGit(projectRoot, ['remote', 'get-url', first], { timeout: 2000 });
  return firstUrl.ok && firstUrl.out ? firstUrl.out : null;
}

function readJsonSafe(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Resolves the external state directory for projectRoot inside stateRepo/projects/<slug>.
 * Priority:
 * 1. Exact normalized git remote match against .ai-kit.json "remotes" array.
 * 2. Safe basename/slug fallback only when either the project has no remote OR the state entry defines no remotes.
 */
export function resolveExternalStateDir(projectRoot, stateRepo, { remoteUrl } = {}) {
  if (!projectRoot || !stateRepo) return null;
  const projectsDir = join(stateRepo, 'projects');
  if (!existsSync(projectsDir)) return null;

  const rawRemote = remoteUrl !== undefined ? remoteUrl : getGitRemoteUrl(projectRoot);
  const normalizedRemote = normalizeGitRemote(rawRemote);

  let entries = [];
  try {
    entries = readdirSync(projectsDir);
  } catch {
    return null;
  }

  const dirs = entries
    .map((slug) => ({ slug, stateDir: join(projectsDir, slug) }))
    .filter(({ stateDir }) => {
      try {
        return statSync(stateDir).isDirectory();
      } catch {
        return false;
      }
    });

  // Pass 1: exact normalized git remote match
  if (normalizedRemote) {
    for (const { slug, stateDir } of dirs) {
      const cfg = readJsonSafe(join(stateDir, '.ai-kit.json'));
      if (!cfg || !Array.isArray(cfg.remotes) || cfg.remotes.length === 0) continue;
      const normalizedList = cfg.remotes.map(normalizeGitRemote).filter(Boolean);
      if (normalizedList.includes(normalizedRemote)) {
        return { stateDir, slug, matchedBy: 'remote', remote: normalizedRemote };
      }
    }
  }

  // Pass 2: basename / slug fallback (safe: never overrides a mismatched explicit remote)
  const rawBase = basename(resolve(projectRoot));
  const candidates = [...new Set([rawBase, rawBase.toLowerCase(), slugifyProjectName(rawBase)])];
  for (const cand of candidates) {
    const found = dirs.find((d) => d.slug === cand);
    if (!found) continue;
    const cfgPath = join(found.stateDir, '.ai-kit.json');
    const handoffPath = join(found.stateDir, 'docs', 'HANDOFF.md');
    if (!existsSync(cfgPath) && !existsSync(handoffPath)) continue;

    const cfg = readJsonSafe(cfgPath);
    const hasExplicitRemotes = Array.isArray(cfg?.remotes) && cfg.remotes.length > 0;
    if (hasExplicitRemotes && normalizedRemote && cfg?.matchByName !== true) {
      continue;
    }
    return { stateDir: found.stateDir, slug: found.slug, matchedBy: 'name', remote: normalizedRemote };
  }

  return null;
}

/**
 * Safely keeps stateRepo up-to-date with its upstream remote without blocking or corrupting local work.
 * - No remote / not a git repo -> silent no-op.
 * - Dirty working tree -> skips pull safely and returns warning.
 * - Behind only -> fast-forward merge.
 * - Ahead + behind -> attempts clean rebase; aborts immediately on conflict so repo stays clean.
 * - Offline / timeout -> returns warning so caller falls back to local copy.
 */
export function syncStateRepo(stateRepo, { timeoutMs = 5000 } = {}) {
  if (!stateRepo || !existsSync(stateRepo) || !existsSync(join(stateRepo, '.git'))) {
    return { ok: true, status: 'not-git', warning: null };
  }

  const remotes = runGit(stateRepo, ['remote'], { timeout: 2000 });
  if (!remotes.ok || !remotes.out) {
    return { ok: true, status: 'no-remote', warning: null };
  }

  const dirty = runGit(stateRepo, ['status', '--porcelain'], { timeout: 2000 });
  if (dirty.ok && dirty.out) {
    return {
      ok: true,
      status: 'dirty',
      warning: `ai-kit-state tem alterações locais não commitadas (auto-sync pulado)`,
    };
  }

  const fetched = runGit(stateRepo, ['fetch', '--quiet'], { timeout: timeoutMs, nonInteractive: true });
  if (!fetched.ok) {
    const reason = fetched.timedOut ? 'timeout' : 'offline/auth';
    return {
      ok: false,
      status: 'fetch-failed',
      warning: `falha ao atualizar ai-kit-state (${reason}); usando cópia local`,
    };
  }

  const counts = runGit(stateRepo, ['rev-list', '--left-right', '--count', 'HEAD...@{u}'], { timeout: 2000 });
  if (!counts.ok || !counts.out) {
    return { ok: true, status: 'no-upstream', warning: null };
  }

  const [aheadStr, behindStr] = counts.out.split(/\s+/);
  const ahead = Number.parseInt(aheadStr, 10) || 0;
  const behind = Number.parseInt(behindStr, 10) || 0;

  if (behind === 0) {
    return { ok: true, status: 'up-to-date', ahead, behind: 0, warning: null };
  }

  if (ahead === 0) {
    const merged = runGit(stateRepo, ['merge', '--ff-only', '--quiet', '@{u}'], { timeout: 3000 });
    if (merged.ok) {
      return { ok: true, status: 'updated', ahead: 0, behind, warning: null };
    }
    return {
      ok: false,
      status: 'ff-failed',
      warning: `falha no fast-forward do ai-kit-state; rode git pull em ${stateRepo}`,
    };
  }

  const rebased = runGit(stateRepo, ['rebase', '--quiet', '@{u}'], { timeout: 5000 });
  if (rebased.ok) {
    return { ok: true, status: 'rebased', ahead, behind, warning: null };
  }

  runGit(stateRepo, ['rebase', '--abort'], { timeout: 3000 });
  return {
    ok: false,
    status: 'conflict',
    warning: `ai-kit-state divergiu com conflito; resolva manualmente com git pull --rebase em ${stateRepo}`,
  };
}

/**
 * Stages scoped changes in stateRepo, commits (if anything staged), syncs with upstream, and pushes.
 */
export function commitAndPushStateRepo(
  stateRepo,
  { scope = null, message = 'docs: update session handoff', push = true, timeoutMs = 8000 } = {}
) {
  if (!stateRepo || !existsSync(join(stateRepo, '.git'))) {
    return { ok: false, committed: false, pushed: false, status: 'not-git', message: 'stateRepo is not a git repository' };
  }

  const addTarget = scope ? relative(resolve(stateRepo), resolve(scope)) || '.' : '.';
  const added = runGit(stateRepo, ['add', '--', addTarget], { timeout: 3000 });
  if (!added.ok) {
    return { ok: false, committed: false, pushed: false, status: 'add-failed', message: added.err };
  }

  const hasStaged = !runGit(stateRepo, ['diff', '--cached', '--quiet'], { timeout: 2000 }).ok;
  let committed = false;
  if (hasStaged) {
    const commitRes = runGit(stateRepo, ['commit', '-m', message], { timeout: 5000 });
    if (!commitRes.ok) {
      return { ok: false, committed: false, pushed: false, status: 'commit-failed', message: commitRes.err };
    }
    committed = true;
  }

  if (!push) {
    return { ok: true, committed, pushed: false, status: committed ? 'committed' : 'clean' };
  }

  const remotes = runGit(stateRepo, ['remote'], { timeout: 2000 });
  if (!remotes.ok || !remotes.out) {
    return { ok: true, committed, pushed: false, status: 'no-remote' };
  }

  const synced = syncStateRepo(stateRepo, { timeoutMs });
  if (!synced.ok && synced.status === 'conflict') {
    return { ok: false, committed, pushed: false, status: 'conflict', message: synced.warning };
  }

  const pushRes = runGit(stateRepo, ['push'], { timeout: timeoutMs, nonInteractive: true });
  if (!pushRes.ok) {
    return {
      ok: false,
      committed,
      pushed: false,
      status: 'push-failed',
      message: pushRes.err || 'git push failed',
    };
  }

  return { ok: true, committed, pushed: true, status: 'pushed' };
}
