const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Module = require('node:module');

let mockedResponse;
const original = Module._load;
Module._load = function(name, ...args) {
  if (name === 'electron') return { net: { fetch: async () => mockedResponse }, app: { getPath: () => { throw Error('no user data in test'); } } };
  return original.call(this,name,...args);
};
let updater;
try { updater = require('../lib/laws-update'); } finally { Module._load = original; }

function base(server='nova-sa') {
  return JSON.parse(fs.readFileSync(path.join(__dirname,'..','data',server==='nova-sa'?'':server,'bundle.json'),'utf8'));
}
function manifest(bundle) {
  bundle.integrity={version:1,removedIds:[],docs:bundle.docs.map(d=>{
    d.chars=Array.from(d.markdown).length;
    return {id:d.id,kind:d.kind,forum:d.forum,posts:d.posts,chars:d.chars,sha256:crypto.createHash('sha256').update(d.markdown,'utf8').digest('hex')};
  })};
  return bundle;
}
for(const server of ['nova-sa','nova-mirage','nova-newera','rmrp']) {
  test('legacy existing bundle: '+server,()=>assert.equal(updater.validateBundle(base(server),server).project,server));
  test('new manifest checks: '+server,()=>assert.equal(updater.validateBundle(manifest(base(server)),server).project,server));
}
test('reject count mismatch',()=>{const b=base();b.count--;assert.throws(()=>updater.validateBundle(b,'nova-sa'))});
test('reject wrong server',()=>assert.throws(()=>updater.validateBundle(base('nova-mirage'),'nova-sa')));
test('reject unknown project',()=>{const b=base(); b.project='constructor'; assert.throws(()=>updater.validateBundle(b));});
test('reject missing forum document even with adjusted count',()=>{const b=base();b.docs.pop();b.count--;assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject duplicate ID and file',()=>{const b=base();b.docs[1]=b.docs[0];assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject foreign source',()=>{const b=base();b.docs[0].url='https://forum.rmrp.ru/threads/'+b.docs[0].id+'/';assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject unsafe file path',()=>{const b=base();b.docs[0].file='laws/../foo.md';assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject missing post',()=>{const b=base();const d=b.docs.find(d=>d.posts>1);d.markdown=d.markdown.replace(/^## Пост 2 — /m,'## lost — ');assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject tampered manifest text',()=>{const b=manifest(base());b.docs[0].markdown+=' tamper';assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject incorrect hash with unchanged characters',()=>{const b=manifest(base());b.integrity.docs[0].sha256='0'.repeat(64);assert.throws(()=>updater.validateBundle(b,'nova-sa'));});
test('reject unexplained replacement of previous document at equal counts',()=>{
  const old=base(), b=base(),d=b.docs[0],id=d.id;
  d.id='99999999';d.file=d.file.replace(id,d.id);d.markdown=d.markdown.replace(d.url,d.url.replace(id,d.id));d.url=d.url.replace(id,d.id);
  assert.equal(updater.validateBundle(b,'nova-sa').count,76);
  assert.throws(()=>updater.validateAgainstBaseline(b,old,'nova-sa'),/отсутствует/);
  manifest(b);b.integrity.removedIds=[id];assert.equal(updater.validateAgainstBaseline(b,old,'nova-sa').count,76);
});
test('fetch rejects wrong server and accepts same-server baseline',async()=>{
  mockedResponse={ok:true,json:async()=>base('rmrp')};
  await assert.rejects(updater.fetchRemoteBundle('nova-sa',base()),/другого сервера/);
  mockedResponse={ok:true,json:async()=>base()};
  assert.equal((await updater.fetchRemoteBundle('nova-sa',base())).count,76);
});
