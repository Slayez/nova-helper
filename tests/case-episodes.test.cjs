const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const parser=require('../lib/law-parser');
const engine=require('../renderer/calc-engine');
const policy=require('../renderer/calc-policy');
const cache=new Map();
function item(server,file,id,num,code,episodeId) {
  const k=server+'/'+id;
  if(!cache.has(k)){
    const d=JSON.parse(fs.readFileSync(path.join(__dirname,'../data',file),'utf8')).docs.find(x=>String(x.id)===id);
    assert.ok(d,k);
    cache.set(k,parser.parseDocument(d.markdown,{...d,server}));
  }
  const a=cache.get(k).articles.find(a=>String(a.num)===num);
  assert.ok(a,k+'/'+num);
  return {...a,docId:id,id:id+'#'+a.id,code,docType:'code',...(episodeId?{episodeId}:{} )};
}
function calc(serverId,items,options={}) {return engine.calculate({serverId,items,options,policy});}
test('New Era independent repeat article is counted only once per actual episode',()=>{
  const a=item('nova-newera','nova-newera/bundle.json','412044','1','ДК');
  const repeated={...a,episodeId:'2'};
  let t=calc('nova-newera',[a,a,repeated]);
  assert.equal(t.complete,true);
  assert.equal(t.fineMin,14000);
  assert.equal(t.fineMax,14000);
  assert.deepEqual(t.acceptedKeys,[a.id,a.id+'@episode:2']);
  assert.equal(t.excludedItems.length,0);
});
test('New Era shared road sanction only deduplicates within same episode',()=>{
  const a=item('nova-newera','nova-newera/bundle.json','412044','6','ДК'),b=item('nova-newera','nova-newera/bundle.json','412044','6.1','ДК');
  assert.equal(calc('nova-newera',[a,b]).fineMax,20000);
  assert.equal(calc('nova-newera',[a,{...b,episodeId:'2'}]).fineMax,40000);
});
test('Only independent accepted charges are present for the protocol; general norms excluded',()=>{
  const a=item('rmrp','rmrp/bundle.json','58209','39','УК'),gen=item('rmrp','rmrp/bundle.json','58209','30','УК'),proc=item('rmrp','rmrp/bundle.json','58424','13','ПК');
  const t=calc('rmrp',[gen,proc,a]);
  assert.equal(t.complete,true);
  assert.deepEqual(t.acceptedKeys,[a.id]);
  assert.deepEqual(t.excludedItems.map(x=>x.key),[gen.id,proc.id]);
  assert.equal(calc('rmrp',[gen,proc]).complete,false);
});

test('Horizon default episode is distinct from explicitly added second episode; exempt charge excluded',()=>{
  const a=item('nova-sa','bundle.json','411156','12','ДК'),b=item('nova-sa','bundle.json','411156','13','ДК','2');
  const t=calc('nova-sa',[a,b]);assert.equal(t.fineMax,40000);
  const released=calc('nova-sa',[a],{itemChoices:{[a.id]:{registrationException:'yes'}}});
  assert.equal(released.complete,true);assert.equal(released.hasFine,false);
  assert.deepEqual(released.acceptedKeys,[]);assert.deepEqual(released.noChargeKeys,[a.id]);
});
test('New Era negative factual condition resolves without a punishable charge or protocol entry',()=>{
  const a=item('nova-newera','nova-newera/bundle.json','412044','43','ДК');
  const t=calc('nova-newera',[a],{itemChoices:{[a.id]:{markingDanger:'no'}}});
  assert.equal(t.complete,true);assert.equal(t.hasFine,false);assert.deepEqual(t.acceptedKeys,[]);
  assert.deepEqual(t.noChargeKeys,[a.id]);
});
