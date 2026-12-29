/* Integration regressions independently derived from the 2026-12-29 law snapshot.
 * Exercise the actual data -> law-parser -> IC/OOC modules, no profile/network. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const parser=require('../lib/law-parser');
const engine=require('../renderer/calc-engine');
const policy=require('../renderer/calc-policy');
const admin=require('../renderer/admin-calc');
const base=path.resolve(__dirname,'../data');
const paths={'nova-sa':'bundle.json','nova-mirage':'nova-mirage/bundle.json','nova-newera':'nova-newera/bundle.json',rmrp:'rmrp/bundle.json'};
const cache=new Map();
function doc(server,id){
  const k=server+'/'+id;
  if(!cache.has(k)){
    const bundle=JSON.parse(fs.readFileSync(path.join(base,paths[server]),'utf8'));
    const d=bundle.docs.find(x=>String(x.id)===id);
    assert.ok(d,k);
    cache.set(k,parser.parseDocument(d.markdown,{...d,server}));
  }
  return cache.get(k);
}
function entry(server,id,num,code){
  const a=doc(server,id).articles.find(a=>String(a.num)===num);
  assert.ok(a,server+'/'+id+'/'+num);
  return {...a,docId:id,code,docType:code==='rules'?'rules':'laws'};
}
const calc=(serverId,items,options={})=>engine.calculate({serverId,items,options,policy});
const rng=(r,l,h)=>[r[l],r[h]];
test('all four snapshots parse without exceptions and retain exact article identities',()=>{
  for(const [s,rel] of Object.entries(paths)){
    const b=JSON.parse(fs.readFileSync(path.join(base,rel),'utf8'));
    assert.equal(b.docs.length,{ 'nova-sa':76,'nova-mirage':67,'nova-newera':72,rmrp:58 }[s]);
    for(const d of b.docs){
      const p=doc(s,String(d.id));
      const ids=p.articles.map(a=>a.id);
      assert.equal(ids.length,new Set(ids).size,s+'/'+d.id);
      assert.ok(ids.every(Boolean),s+'/'+d.id);
    }
  }
});
test('shared Nova rules: exact 2.1, MUTE 3.1/3.3/3.6/3.8',()=>{
  for(const s of ['nova-sa','nova-mirage','nova-newera']){
    assert.ok(entry(s,'406242','2.1','rules'));
    const a=entry(s,'406242','3.1','rules');
    assert.deepEqual(rng(admin.suggestRange([a],'mute',s),'min','max'),[30,180]);
    for(const num of ['3.3','3.6','3.8'])assert.match(entry(s,'406242',num,'rules').punishment,/MUTE/i);
  }
});
test('New Era retains criminal code and correct separate IC years and stars',()=>{
  const d=doc('nova-newera','412046');
  assert.ok(d.articles.length>=116);
  const items=['6.1','6.2'].map(n=>entry('nova-newera','412046',n,'УК'));
  assert.deepEqual(items.map(a=>a.stars),[4,5]);
  const r=calc('nova-newera',items);
  assert.deepEqual(rng(r,'sentMin','sentMax'),[108,108]);
  assert.equal(r.hasTerm,false);
});
test('New Era administrative days=minutes and alternative fine or custody',()=>{
  const direct=entry('nova-newera','412045','17','АК');
  assert.deepEqual(rng(calc('nova-newera',[direct]),'termMin','termMax'),[20,20]);
  const e=entry('nova-newera','412045','11','АК');
  const missing=calc('nova-newera',[e]);
  assert.equal(missing.complete,false);
  assert.equal(missing.hasFine,false);
  assert.equal(missing.hasTerm,false);
  const fine=calc('nova-newera',[e],{itemChoices:{[e.id]:{mode:'fine'}}});
  assert.deepEqual(rng(fine,'fineMin','fineMax'),[5000,40000]);
  assert.equal(fine.hasTerm,false);
  const term=calc('nova-newera',[e],{itemChoices:{[e.id]:{mode:'custody'}}});
  assert.deepEqual(rng(term,'termMin','termMax'),[10,10]);
  assert.equal(term.hasFine,false);
});
test('Horizon caps road fines and prison minutes, preserves mixed duration bounds',()=>{
  const roads=['19','20','21'].map(n=>entry('nova-sa','411156',n,'ДК'));
  assert.equal(calc('nova-sa',roads).fineMax,50000);
  const felony=entry('nova-sa','411152','12.10','УК');
  assert.equal(calc('nova-sa',[felony]).termMax,50);
  const dur=calc('nova-sa',[entry('nova-sa','411152','10.11','УК')]);
  assert.deepEqual(rng(dur,'termMin','termMax'),[12,21]);
  assert.deepEqual(rng(dur,'sentMin','sentMax'),[4,7]);
  const repeal=calc('nova-sa',[entry('nova-sa','411152','11.3','УК')]);
  assert.equal(repeal.complete,false);
  assert.equal(repeal.hasTerm,false);
  assert.equal(repeal.banDays,0);
});
test('Mirage absorption, distinct article parts, no guessed OOC minutes',()=>{
  const r=calc('nova-mirage',['6.3','7.1'].map(n=>entry('nova-mirage','414308',n,'УК')));
  assert.deepEqual(rng(r,'sentMin','sentMax'),[48,60]);
  assert.equal(r.hasTerm,false);
  const a=entry('nova-mirage','414308','6.1','УК');
  assert.ok(a.parts.length>=2);
  assert.equal(calc('nova-mirage',[a]).complete,false);
  for(const [idx,expected] of [[0,[24,36,3]],[1,[36,48,4]]]){
    let result=calc('nova-mirage',[a],{itemChoices:{[a.id]:{partId:a.parts[idx].id}}});
    assert.deepEqual([result.sentMin,result.sentMax,result.maxStars],expected);
  }
});
test('RMRP restored court and KoAP articles, fifteen-year cap and true fine interval',()=>{
  assert.equal(doc('rmrp','36288').articles.length,77);
  assert.ok(entry('rmrp','58229','6.5','АК'));
  assert.ok(entry('rmrp','58229','6.6','АК'));
  const felony=['40','56','59'].map(n=>entry('rmrp','58209',n,'УК'));
  assert.deepEqual(rng(calc('rmrp',felony),'sentMin','sentMax'),[180,180]);
  const fines=['5.1','5.2'].map(n=>entry('rmrp','58229',n,'АК'));
  assert.deepEqual(rng(calc('rmrp',fines),'fineMin','fineMax'),[30000,70000]);
});
test('RMRP alternate sanctions are not added together; choose exactly one',()=>{
  const e=entry('rmrp','58229','8.1','АК');
  const none=calc('rmrp',[e]);assert.equal(none.complete,false);
  assert.equal(none.hasTerm,false);assert.equal(none.hasFine,false);
  const fine=calc('rmrp',[e],{itemChoices:{[e.id]:{mode:'fine'}}});
  assert.deepEqual(rng(fine,'fineMin','fineMax'),[10000,30000]);
  assert.equal(fine.hasTerm,false);
  const arrest=calc('rmrp',[e],{itemChoices:{[e.id]:{mode:'custody'}}});
  assert.deepEqual(rng(arrest,'termMin','termMax'),[7,7]);
  assert.equal(arrest.hasFine,false);
});
test('OOC range reflects voice/text variants, invalid commands not copyable',()=>{
  const a=entry('rmrp','42266','4.7','rules');
  assert.deepEqual(rng(admin.suggestRange([a],'mute','rmrp'),'min','max'),[30,120]);
  const cmd=admin.buildCommand({items:[a],cmd:'mute',serverId:'rmrp',staticId:'abc 12',term:'-5'});
  assert.equal(cmd.ok,false);assert.equal(cmd.command,'');
  const b=entry('nova-sa','406242','3.1','rules');
  const valid=admin.buildCommand({items:[b],cmd:'mute',serverId:'nova-sa',staticId:'12345',term:'60'});
  assert.equal(valid.ok,true);assert.match(valid.command,/^\/mute 12345 60 /);
});