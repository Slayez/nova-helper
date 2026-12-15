const fs = require('fs');
let net = null;
try { net = require('electron').net; } catch {}
const REPO = 'Slayez/nova-helper';
const API_LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const UA = 'Nova-Law-Helper/1.3';

function fetchFn() { return (net && net.fetch) || fetch; }
function parseVer(s) {
  const m = String(s || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function isNewer(remote, current) {
  const a = parseVer(remote), b = parseVer(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
  return false;
}

async function checkForUpdate(currentVersion) {
  const res = await fetchFn()(API_LATEST, {
    cache: 'no-store',
    headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json' },
  });
  if (res.status === 404) return { updateAvailable: false, currentVersion, reason: 'no-releases' };
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  const rel = await res.json();
  const version = parseVer(rel.tag_name || '') ? String(rel.tag_name).replace(/^v/i, '') : '';
  const asset = (rel.assets || []).find((a) => /\.exe$/i.test(a.name || '')) || null;
  return {
    updateAvailable: isNewer(version, currentVersion),
    currentVersion,
    version: version || currentVersion,
    tag: rel.tag_name || '',
    name: rel.name || rel.tag_name || '',
    notes: rel.body || '',
    url: rel.html_url || `https://github.com/${REPO}/releases/latest`,
    publishedAt: rel.published_at || '',
    asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size || 0 } : null,
  };
}

async function downloadAsset(url, destPath, onProgress) {
  const res = await fetchFn()(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Скачивание: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') || 0);
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const ws = fs.createWriteStream(destPath);
    let done = 0;
    for (;;) {
      const { done: eof, value } = await reader.read();
      if (eof) break;
      ws.write(Buffer.from(value));
      done += value.length;
      if (onProgress) onProgress(total ? done / total : 0, done, total);
    }
    await new Promise((r) => ws.end(r));
  } else {
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(destPath, buf);
    if (onProgress) onProgress(1, buf.length, total || buf.length);
  }
  return destPath;
}

module.exports = { REPO, parseVer, isNewer, checkForUpdate, downloadAsset };
