const fs = require('fs');
const path = require('path');
const { net, app } = require('electron');
const lawDiff = require('./law-diff');

const REPO = 'Slayez/nova-laws';
const BRANCH = 'main';
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}`;
const API_URL = `https://api.github.com/repos/${REPO}`;
const USER_AGENT = 'Law-Helper/1.7';
const { getServer } = require('./servers');

function bundlePathFor(prefix) {
  return prefix ? `${prefix}bundle.json` : 'bundle.json';
}
function serverPrefix(server) {
  const s = getServer(server);
  return s.rawPrefix || '';
}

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

const FORUM_FLOORS = {
  'nova-sa': { laws: { '1478':35,'1479':2 }, rules:{'893':1,'895':3,'896':5,'1135':3,'1242':6,'1243':21} },
  'nova-mirage': { laws:{'929':28},rules:{'893':1,'895':3,'896':5,'1135':3,'1242':6,'1243':21} },
  'nova-newera': { laws:{'1320':33},rules:{'893':1,'895':3,'896':5,'1135':3,'1242':6,'1243':21} },
  rmrp: { laws:{laws:31},rules:{'obschie-pravila-proekta.308':16,'pravila-kriminalnyx-organizacij.309':5,'pravila-gosudarstvennyx-organizacij.310':6} },
};
function normalizeForum(forum) {
  return String(forum || '').replace('pravila-gosudarstvennyx.organizacij.310','pravila-gosudarstvennyx-organizacij.310');
}
function digest(text) {
  return require('crypto').createHash('sha256').update(text, 'utf8').digest('hex');
}
function validateBundle(bundle, expectedServer) {
  if (!bundle || bundle.schema !== 1) throw new Error('неверный формат базы');
  if (!bundle.generatedAt || !Number.isFinite(Date.parse(bundle.generatedAt))) throw new Error('нет даты базы');
  if (!Number.isInteger(bundle.count) || !Array.isArray(bundle.docs) || bundle.count !== bundle.docs.length || !bundle.count) {
    throw new Error('неверное число документов');
  }
  const project = bundle.project;
  if (!Object.hasOwn(FORUM_FLOORS,project) || (expectedServer && project !== expectedServer)) {
    throw new Error('база другого сервера');
  }
  const settings = FORUM_FLOORS[project];
  const host = project === 'rmrp' ? 'forum.rmrp.ru' : 'forum.nova-rp.com';
  const ids = new Set(), files = new Set(), counts = new Map(), records = new Map();
  const integrity = bundle.integrity;
  if (integrity != null) {
    if (integrity.version !== 1 || !Array.isArray(integrity.docs) || integrity.docs.length !== bundle.count ||
      !Array.isArray(integrity.removedIds) || integrity.removedIds.some(id => !/^\d+$/.test(String(id))) ||
      new Set(integrity.removedIds.map(String)).size !== integrity.removedIds.length) {
      throw new Error('неверный манифест базы');
    }
    for (const item of integrity.docs) {
      if (!item || !/^\d+$/.test(String(item.id)) || records.has(String(item.id))) throw new Error('дубликат в манифесте');
      records.set(String(item.id),item);
    }
  }
  for (const d of bundle.docs) {
    if (!d || !/^\d+$/.test(String(d.id)) || typeof d.title !== 'string' || !d.title.trim() ||
      typeof d.markdown !== 'string' || !d.markdown.trim() || !Number.isInteger(d.posts) || d.posts<1 ||
      !['laws','rules'].includes(d.kind) || typeof d.file !== 'string') {
      throw new Error('повреждён документ в базе');
    }
    const id=String(d.id), forum=normalizeForum(d.forum);
    let url;
    try { url = new URL(d.url); } catch { throw new Error('повреждён источник документа'); }
    const thread = url.pathname.match(/\/threads\/(?:[^/?#]+\.)?(\d+)(?:\/|$)/);
    if (url.protocol!=='https:' || url.hostname!==host || !thread || thread[1]!==id || !Object.hasOwn(settings[d.kind],forum)) {
      throw new Error('документ другого сервера или раздела');
    }
    if (!d.file.startsWith(d.kind+'/'+id+' - ') || !d.file.endsWith('.md') || /[\\/]/.test(d.file.slice(d.kind.length+1))) {
      throw new Error('неверный путь документа');
    }
    const f=d.file.toLocaleLowerCase('ru');
    if(ids.has(id)||files.has(f))throw new Error('дубликат документа в базе');
    ids.add(id);files.add(f);
    counts.set(d.kind+'|'+forum,(counts.get(d.kind+'|'+forum)||0)+1);
    const md=d.markdown.replace(/\r\n/g,'\n');
    const header=md.slice(0,2000);
    const posts=header.match(/^- Постов:\s*(\d+)\s*$/m);
    const later=[...md.matchAll(/^## Пост (\d+) — /gm)].map(m=>Number(m[1]));
    if (!md.startsWith('# '+d.title+'\n') || !header.includes('- Источник: '+d.url+'\n') ||
      !posts || Number(posts[1])!==d.posts || later.length!==d.posts-1 ||
      later.some((n,i)=>n!==i+2) || !md.includes('\n---\n') || md.slice(md.indexOf('\n---\n')+5).trim().length<30) {
      throw new Error('неполный текст документа '+id);
    }
    if (integrity) {
      const record=records.get(id), charCount=Array.from(d.markdown).length;
      if (!record || record.kind!==d.kind || normalizeForum(record.forum)!==forum || record.posts!==d.posts ||
        d.chars!==charCount || record.chars!==charCount || record.sha256!==digest(d.markdown)) {
        throw new Error('контрольная сумма документа не совпадает '+id);
      }
    }
  }
  for (const kind of ['laws','rules']) {
    for (const [forum,minimum] of Object.entries(settings[kind])) {
      if ((counts.get(kind+'|'+forum)||0)<minimum) throw new Error('неполный раздел '+forum);
    }
  }
  if (integrity && integrity.removedIds.some(id=>ids.has(String(id)))) throw new Error('неверный список удалённых документов');
  return bundle;
}

function validateAgainstBaseline(candidate, baseline, server) {
  validateBundle(candidate,server);
  if (!baseline) return candidate;
  validateBundle(baseline,server);
  const newerIds = new Map(candidate.docs.map(d=>[String(d.id),d]));
  const removed = new Set((candidate.integrity?.removedIds || []).map(String));
  for (const old of baseline.docs) {
    const fresh = newerIds.get(String(old.id));
    if (!fresh && !removed.has(String(old.id))) throw new Error('в новой базе отсутствует прежний документ '+old.id);
    if (fresh && (fresh.kind!==old.kind || normalizeForum(fresh.forum)!==normalizeForum(old.forum))) {
      throw new Error('в новой базе документ перемещён в другой раздел '+old.id);
    }
    // A single missed thread page must not silently replace a complete prior download.
    if (fresh && !candidate.integrity && fresh.posts<old.posts) throw new Error('в новой базе меньше постов '+old.id);
  }
  return candidate;
}

async function fetchRemoteBundle(server = 'nova-sa', baselineBundle = null) {
  const prefix = serverPrefix(server);
  const url = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${bundlePathFor(prefix)}`;
  return validateAgainstBaseline(await fetchJson(url), baselineBundle, server);
}


async function fetchHistory(limit = 40, server = 'nova-sa') {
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
  return classifyCommits(commits, server);
}

function histCachePath(server = 'nova-sa') {
  return path.join(app.getPath('userData'), 'laws', String(server || 'nova-sa'), 'history-cache.json');
}

function loadHistCache(server) {
  try {
    const data = JSON.parse(fs.readFileSync(histCachePath(server), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function saveHistCache(cache, server) {
  try {
    const p = histCachePath(server);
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
async function classifyCommits(commits, server = 'nova-sa') {
  const cache = loadHistCache(server);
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
      const lc = await fetchLawChanges(full, server);
      c.realChanges = realCount(lc);
      cache[c.sha] = c.realChanges;
      dirty = true;
    } catch (e) {
      if (e && e.status === 403) stopped = true;
    }
  }
  if (dirty) saveHistCache(cache, server);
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
async function fetchLawChanges(commit, server = 'nova-sa') {
  const parent = commit && commit.parents && commit.parents[0];
  const id = getServer(server).id;
  const isContent = (p) => {
    const s = String(p || '');
    if (id === 'nova-sa') return /^(laws|rules)\/.+\.md$/i.test(s);
    if (id === 'rmrp') return /^rmrp\/(laws|rules)\/.+\.md$/i.test(s);
    // Mirage/New Era: собственные законы + общие правила Nova RP (лежат в корневых rules/)
    return new RegExp(`^(?:rules/|${id}/laws/).+\\.md$`, 'i').test(s);
  };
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
  fetchRemoteBundle,
  fetchHistory,
  fetchCommit,
  fetchLawChanges,
  classifyCommits,
  validateBundle,
  validateAgainstBaseline,
};
