/* Mirage IC: source bundle -> actual parser, policy and calculator. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const parser=require('../lib/law-parser');
const engine=require('../renderer/calc-engine');
const policy=require('../renderer/calc-policy');
const bundle=require('../data/nova-mirage/bundle.json');
const sid='nova-mirage', ids={'УК':'414308','АК':'414310','ДК':'414969'};
const parsed={};
function item(code,num,choice={},part=null,episodeId=null){
  const d=bundle.docs.find(d=>d.id===ids[code]);
  const doc=parsed[code]||=parser.parseDocument(d.markdown,{...d,server:sid});
  const a=doc.articles.find(a=>a.num===num);assert.ok(a,code+num);
  return {...a,code,docId:d.id,docType:'laws',episodeId,choice:{...choice,...(part===null?{}:{partId:a.parts[part].id})}};
}
const calc=(items,options={})=>engine.calculate({serverId:sid,items,policy,options});
const fine=r=>[r.fineMin,r.fineMax];
const sentence=r=>[r.sentMin,r.sentMax];
test('Mirage restricted administrative fines reject officers, prosecutor only on medical rules',()=>{
  for(const [num,expected] of [['6.10',[17500,35000]],['9.1',[10000,20000]],['9.2',[7500,15000]],['10.1',[20000,40000]]]){
    let a=item('АК',num);assert.equal(calc([a],{actor:'officer'}).complete,false,num);
    assert.deepEqual(fine(calc([a],{actor:'prosecutor'})),expected,num);
    assert.equal(calc([a],{actor:'court'}).complete,!['9.1','9.2'].includes(num),num);
  }
});
test('Mirage 16.15 retains prior wanted only and halves voluntary surrender in full years',()=>{
  let a=item('УК','16.15',{voluntarySurrender:'yes'},1);
  assert.equal(calc([a]).complete,false);
  const r=calc([a],{priorWanted:2});assert.equal(r.complete,true);assert.deepEqual(sentence(r),[24,36]);assert.equal(r.wantedMin,2);assert.equal(r.maxStars,5);
  assert.equal(calc([a],{priorWanted:6}).complete,false);
  const mixed=calc([a,item('УК','7.1')]);assert.equal(mixed.complete,true);assert.equal(mixed.wantedMin,5);
});
test('Mirage financial collection separated from fines and court-only option',()=>{
  let r=calc([item('УК','11.3',{taxUnpaid:1000,taxPaid:500})]);assert.equal(r.complete,true);assert.deepEqual(sentence(r),[48,60]);assert.equal(r.hasFine,false);assert.match(r.additionalMeasures[0].text,/1\s500/);
  const a=item('УК','11.4',{mode:'compensation',hiddenFunds:2000});
  assert.equal(calc([a],{actor:'officer'}).complete,false);
  r=calc([a],{actor:'court'});assert.equal(r.complete,true);assert.equal(r.hasFine,false);assert.equal(r.hasSentence,false);assert.match(r.additionalMeasures[0].text,/4\s000/);
});
test('Mirage same utterance special crime absorbs admin offense only within event',()=>{
  const a=item('УК','17.3',{},null,'event1'), b=item('АК','7.1',{},null,'event1'), c=item('АК','7.2',{},null,'event2');
  const r=calc([a,b,c]);assert.equal(r.complete,true);assert.deepEqual(sentence(r),[24,36]);assert.deepEqual(fine(r),[10000,20000]);
  assert.equal(calc([item('АК','7.1'),item('АК','7.2')]).complete,false);
});
test('Mirage road parking measures avoid generic alternative, forced stop is required',()=>{
  for(const [num,expected] of [['5.4',[4000,8000]],['5.4.1',[2500,5000]]]){const r=calc([item('ДК',num)]);assert.equal(r.complete,true);assert.deepEqual(fine(r),expected);assert.ok(r.additionalMeasures.length);assert.ok(!r.alternatives.some(a=>a.field==='mode'));}
  assert.equal(calc([item('ДК','3.3')]).complete,false);
  assert.equal(calc([item('ДК','3.3',{forcedStop:'no'})]).hasFine,false);
  assert.deepEqual(fine(calc([item('ДК','3.3',{forcedStop:'yes'})])),[15000,30000]);
  const r=calc([item('ДК','4.3',{recurrence:'repeat'})]);assert.match(r.additionalMeasures[0].text,/Лишение права/);
  assert.equal(calc([item('ДК','4.3',{roadPreviouslyFined:'yes'})]).hasFine,false);
});
test('Mirage fractional fishing fine, bounded and separate from liability limit',()=>{
  const r=calc([item('АК','8.1',{quantity:.25})]);assert.equal(r.complete,true);assert.deepEqual(fine(r),[125,250]);assert.equal(r.alternatives.find(a=>a.field==='quantity').step,'any');
  assert.deepEqual(fine(calc([item('АК','8.1',{quantity:.001})])),[100,100]);
  assert.deepEqual(fine(calc([item('АК','8.1',{quantity:100})])),[37500,75000]);
  assert.equal(calc([item('АК','8.1',{quantity:0})]).complete,false);
});
test('Mirage exceptional mitigation investigator requires prosecutor absent and active cooperation',()=>{
  const a=item('УК','6.1',{exceptionalMitigation:'yes',prosecutorAbsent:'yes',activeCooperation:'yes'},1);
  const r=calc([a],{actor:'officer'});assert.equal(r.complete,true);assert.deepEqual(sentence(r),[24,24]);
  assert.equal(calc([{...a,choice:{...a.choice,activeCooperation:'no'}}],{actor:'officer'}).complete,false);
});
test('Mirage judicial release, voluntary handover, BOLO source',()=>{
  const a=item('УК','7.1',{firstOffenseRelief:'judicialFine',firstOffense:'yes',judicialFine:30000});
  let r=calc([a],{actor:'court'});assert.equal(r.complete,true);assert.equal(r.hasFine,false);assert.equal(r.hasSentence,false);assert.match(r.additionalMeasures[0].text,/30\s000/);
  assert.equal(calc([a],{actor:'prosecutor'}).complete,false);
  r=calc([item('УК','13.1',{voluntaryHandover:'yes'})]);assert.equal(r.complete,true);assert.equal(r.hasSentence,false);
  assert.match(policy.getPolicy(sid).stars.procedureSource[0].article,/65/);
});
