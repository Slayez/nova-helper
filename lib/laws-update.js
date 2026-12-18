const fs = require('fs');
const path = require('path');
const { net, app } = require('electron');
const lawDiff = require('./law-diff');

const REPO = 'Slayez/nova-laws';
const BRANCH = 'main';
const BUNDLE_URL = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/bundle.json`;
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}`;
const API_URL = `https://api.github.com/repos/${REPO}`;
const USER_AGENT = 'Nova-Law-Helper/1.2';

async function fetchJson(url) {
  const res = await net.fetch(url, {
    cache: 'no-store',
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/vnd.github+json, application/json',
    },
  });
  if (!res.ok) {
    const err = new Error(res.status === 404 ? 'not found (404)' : `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function validateBundle(bundle) {
  if (!bundle || bundle.schema !== 1) throw new Error('неверный формат базы');
  if (!bundle.generatedAt || !Number.isFinite(Date.parse(bundle.generatedAt))) throw new Error('нет даты базы');
  if (!Array.isArray(bundle.docs) || !bundle.docs.length) throw new Error('в базе нет документов');
  for (const d of bundle.docs) {
    if (!d || !d.id || !d.title || typeof d.markdown !== 'string' || !d.markdown.trim()) {
      throw new Error('повреждён документ в базе');
    }
  }
  return bundle;
}

async function fetchRemoteBundle() {
  return validateBundle(await fetchJson(BUNDLE_URL));
}

async function fetchHistory(limit = 40) {
  const n = Math.min(100, Math.max(1, Number(limit) || 40));
  const arr = await fetchJson(`${API_URL}/commits?per_page=${n}`);
  if (!Array.isArray(arr)) throw new Error('неверный ответ GitHub');
  const commits = arr.map((c) => ({
    sha: c.sha,
    short: String(c.sha || '').slice(0, 7),
    message: String((c.commit && c.commit.message) || '').split('\n')[0],
    fullMessage: String((c.commit && c.commit.message) || ''),
    date: (c.commit && c.commit.author && c.commit.author.date) || '',
    author: (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name) || '',
    url: c.html_url || `https://github.com/${REPO}/commit/${c.sha}`,
  }));
  return classifyCommits(commits);
}

function histCachePath() {
  return path.join(app.getPath('userData'), 'laws', 'history-cache.json');
}

function loadHistCache() {
  try {
    const data = JSON.parse(fs.readFileSync(histCachePath(), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function saveHistCache(cache) {
  try {
    const p = histCachePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify(cache), 'utf8');
  } catch {}
}

function realCount(lawChanges) {
  return (lawChanges || []).filter((x) => !x.formattingOnly && !x.metaOnly).length;
}

/* Классифицирует новейшие коммиты: realChanges = число документов с реальными
   правками текста (не только служебные ссылки/оформление/метаданные).
   Результат кэшируется по sha в userData, чтобы не жечь лимит GitHub API. */
async function classifyCommits(commits) {
  const cache = loadHistCache();
  let dirty = false;
  let stopped = false;
  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    if (c.sha in cache) {
      c.realChanges = cache[c.sha];
      continue;
    }
    if (stopped || i >= 12) continue;
    try {
      const full = await fetchCommit(c.sha);
      const lc = await fetchLawChanges(full);
      c.realChanges = realCount(lc);
      cache[c.sha] = c.realChanges;
      dirty = true;
    } catch (e) {
      if (e && e.status === 403) stopped = true;
    }
  }
  if (dirty) saveHistCache(cache);
  return commits;
}

async function fetchCommit(sha) {
  if (!/^[0-9a-f]{7,40}$/i.test(String(sha || ''))) throw new Error('неверный хеш версии');
  const c = await fetchJson(`${API_URL}/commits/${sha}`);
  const files = (c.files || []).map((f) => ({
    filename: f.filename,
    previous_filename: f.previous_filename || '',
    status: f.status,
    additions: f.additions || 0,
    deletions: f.deletions || 0,
    changes: f.changes || 0,
    patch: typeof f.patch === 'string' ? f.patch : '',
  }));
  return {
    sha: c.sha,
    short: String(c.sha || '').slice(0, 7),
    message: String((c.commit && c.commit.message) || ''),
    date: (c.commit && c.commit.author && c.commit.author.date) || '',
    author: (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name) || '',
    url: c.html_url || `https://github.com/${REPO}/commit/${c.sha}`,
    parents: (c.parents || []).map((p) => p.sha).filter(Boolean),
    files,
  };
}

function rawUrl(ref, filename) {
  const path = String(filename || '')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `${RAW_BASE}/${encodeURIComponent(ref)}/${path}`;
}

async function fetchText(url) {
  const res = await net.fetch(url, {
    cache: 'no-store',
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/plain' },
  });
  if (!res.ok) {
    const err = new Error(res.status === 404 ? 'not found (404)' : `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.text();
}

/* Скачивает старую и новую версии каждого закона и сравнивает их по статьям. */
async function fetchLawChanges(commit) {
  const parent = commit && commit.parents && commit.parents[0];
  const isContent = (p) => /^(laws|rules)\/.+\.md$/i.test(p || '');
  const files = ((commit && commit.files) || []).filter((f) => isContent(f.filename) || isContent(f.previous_filename));

  return Promise.all(files.map(async (f) => {
    const oldPath = f.previous_filename || f.filename;
    let oldMd = '';
    let newMd = '';
    try {
      if (f.status !== 'added' && parent) oldMd = await fetchText(rawUrl(parent, oldPath));
      if (f.status !== 'removed') newMd = await fetchText(rawUrl(commit.sha, f.filename));
      return lawDiff.diffLawFile({ ...f, oldMd, newMd });
    } catch (e) {
      return lawDiff.diffLawFile({
        ...f,
        unavailable: true,
        error: String((e && e.message) || e),
      });
    }
  }));
}

module.exports = {
  REPO,
  BUNDLE_URL,
  fetchRemoteBundle,
  fetchHistory,
  fetchCommit,
  fetchLawChanges,
  classifyCommits,
  validateBundle,
};
