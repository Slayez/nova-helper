'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const parser=require('../lib/law-parser');
const engine=require('../renderer/calc-engine');
const policy=require('../renderer/calc-policy');
const bundle=require('../data/nova-newera/bundle.json');
const sourceIds={'УК':'412046','АК':'412045','ДК':'412044'};
const parsed=Object.fromEntries(Object.entries(sourceIds).map(([code,id])=>{
  const d=bundle.docs.find(x=>String(x.id)===id);
  return [code,parser.parseDocument(d.markdown,{...d,server:'nova-newera'}).articles];
}));
function entry(code,num){
  const a=parsed[code].find(x=>x.num===String(num));
  assert.ok(a,code+' '+num);
  return {...a,docId:sourceIds[code],code,docType:'laws'};
}
function calc(code,num,choice={},options={}){
  const a=entry(code,num);
  return engine.calculate({serverId:'nova-newera',items:[a],options:{...options,itemChoices:{[a.id]:choice}},policy});
}
const fine=r=>[r.fineMin,r.fineMax];
const term=r=>[r.termMin,r.termMax];
const fields=r=>r.alternatives.map(x=>x.field);
const measure=(r,rx,required)=>r.additionalMeasures.some(x=>rx.test(x.text)&&(required===undefined||x.required===required));

test('ДК12 requires dangerous driving fact, preserves fixed fine and licence withdrawal',()=>{
  const incomplete=calc('ДК','12');assert.equal(incomplete.complete,false);assert.ok(fields(incomplete).includes('roadDanger'));
  const no=calc('ДК','12',{roadDanger:'no'});assert.equal(no.complete,true);assert.deepEqual(fine(no),[10000,10000]);assert.equal(no.hasTerm,false);assert.ok(measure(no,/лицензи|прав/i,true));
  const yes=calc('ДК','12',{roadDanger:'yes'});assert.equal(yes.complete,true);assert.deepEqual(fine(yes),[10000,10000]);assert.deepEqual(term(yes),[20,20]);
});
test('ДК8 distinguishes transferor and driver subject, references ДК1.3',()=>{
  assert.equal(calc('ДК','8').complete,false);
  const owner=calc('ДК','8',{roadSubject:'owner'});assert.equal(owner.complete,true);assert.deepEqual(fine(owner),[20000,20000]);assert.equal(owner.hasTerm,false);
  const driver=calc('ДК','8',{roadSubject:'driver'});assert.equal(driver.complete,true);assert.equal(driver.hasFine,false);assert.deepEqual(term(driver),[20,20]);assert.equal(driver.wantedMax,2);
});
test('АК42 always requires actor and separate statutory subjects, no max invented',()=>{
  for(const [subject,max] of [['civilian',30000],['official',60000],['organization',200000]]){
    const r=calc('АК','42',{adminSubject:subject},{actor:'prosecutor'});assert.equal(r.complete,true);assert.deepEqual(fine(r),[5000,max]);
  }
  assert.equal(calc('АК','42',{}, {actor:'court'}).complete,false);
  assert.equal(calc('АК','42',{adminSubject:'organization'},{actor:'officer'}).complete,false);
  assert.equal(calc('АК','42',{adminSubject:'organization',recurrence:'repeat'},{actor:'court'}).complete,false);
});
test('ДК43/45 conditional fines do not apply when required factual condition absent',()=>{
  for(const [n,field] of [['43','markingDanger'],['45','mergeFailedYield']]){
    assert.equal(calc('ДК',n).complete,false);
    const no=calc('ДК',n,{[field]:'no'});assert.equal(no.complete,true);assert.equal(no.hasFine,false);
    const yes=calc('ДК',n,{[field]:'yes'});assert.equal(yes.complete,true);assert.equal(yes.fineMax,1000);
  }
});
test('АК and УК exclusively court tags apply to custody and fine, not just replacement fine',()=>{
  for(const [code,number,choice] of [['АК','23',{}],['АК','37',{mode:'custody'}],['УК','16.4',{}],['УК','16.4',{mode:'fine'}]]){
    assert.equal(calc(code,number,choice).complete,false);
    assert.equal(calc(code,number,choice,{actor:'officer'}).complete,false);
    assert.equal(calc(code,number,choice,{actor:'prosecutor'}).complete,false);
    assert.equal(calc(code,number,choice,{actor:'court'}).complete,true);
  }
});
test('Combined court/prosecutor mark also restricts custody',()=>{
  const r=calc('УК','16.3',{}, {actor:'officer'});assert.equal(r.complete,false);assert.ok(r.errors.length);
  assert.equal(calc('УК','16.3',{}, {actor:'prosecutor'}).complete,true);
});
test('ДК and АК institutional competence only if execution actor selected; no mandatory questions for arithmetic',()=>{
  const basic=calc('ДК','1');assert.equal(basic.complete,true);assert.ok(!fields(basic).includes('actorAgency'));
  assert.equal(calc('ДК','1',{}, {actor:'officer'}).complete,false);
  assert.equal(calc('ДК','1',{}, {actor:'officer',actorAgency:'fib-nsb'}).complete,false);
  assert.equal(calc('ДК','1',{}, {actor:'officer',actorAgency:'lspd'}).complete,true);
  assert.equal(calc('АК','12',{}, {actor:'officer',actorAgency:'fib-other',fibException:'no'}).complete,false);
  assert.equal(calc('АК','12',{}, {actor:'officer',actorAgency:'fib-other',fibException:'yes'}).complete,true);
  assert.equal(calc('АК','12',{}, {actor:'officer',actorAgency:'ng',ngAuthorized:'no'}).complete,false);
  assert.equal(calc('АК','12',{}, {actor:'officer',actorAgency:'ng',ngAuthorized:'yes'}).complete,true);
});
test('Government or immune special status prevents unauthorized ordinary officer decision',()=>{
  assert.equal(calc('УК','6.1',{}, {subjectStatus:'government',actor:'officer'}).complete,false);
  assert.equal(calc('УК','6.1',{}, {subjectStatus:'government',actor:'prosecutor'}).complete,true);
  assert.equal(calc('УК','6.1',{}, {subjectStatus:'immune',actor:'court'}).complete,false);
  assert.equal(calc('УК','6.1',{mode:'fine'}, {subjectStatus:'immune',actor:'court'}).complete,true);
  assert.equal(calc('АК','12',{}, {subjectStatus:'immune',actor:'prosecutor',immuneAuthority:'no'}).complete,false);
  assert.equal(calc('АК','12',{}, {subjectStatus:'immune',actor:'prosecutor',immuneAuthority:'yes'}).complete,true);
});
test('Repeated conditional offence never manufactures arrest where special fact not satisfied',()=>{
  for(const [n,choice] of [['2',{roadAggravated:'no'}],['3',{intoxicationProven:'no'}],['12',{roadDanger:'no'}],['18',{road18Severity:'basic'}]]){
    let r=calc('ДК',n,{...choice,recurrence:'repeat'});
    assert.equal(r.complete,false);assert.equal(r.hasTerm,false);assert.ok(r.unresolved.some(x=>x.includes('Conflict')));
  }
  const r=calc('ДК','3',{intoxicationProven:'yes',recurrence:'repeat'});assert.equal(r.complete,true);assert.deepEqual(term(r),[30,30]);assert.equal(r.hasFine,false);
});
test('АК13 warning compliance is valid qualitative outcome; repeated warning requires manual decision',()=>{
  const no=calc('АК','13',{refusedWarning:'no'});assert.equal(no.complete,true);assert.equal(no.hasFine,false);
  assert.ok(measure(no,/Предупреждение/,true));assert.ok(no.acceptedKeys.length);
  const repeat=calc('АК','13',{refusedWarning:'no',recurrence:'repeat'});assert.equal(repeat.complete,false);assert.equal(repeat.hasTerm,false);
  assert.ok(repeat.unresolved.some(x=>x.includes('repeatWarningConflict')));
});
test('АК24 and АК47 special recurrence preserve previous correct cases',()=>{
  const a=calc('АК','24',{recurrence:'repeat'});assert.equal(a.complete,true);assert.deepEqual(term(a),[20,20]);assert.equal(a.hasFine,false);
  const b=calc('АК','47',{recurrence:'repeat'},{actor:'prosecutor'});assert.equal(b.complete,true);assert.deepEqual(fine(b),[5000,100000]);
});
test('ДК2 explicit discretionary decisions, no default custody or licence measure',()=>{
  assert.equal(calc('ДК','2',{roadAggravated:'yes'}).complete,false);
  const no=calc('ДК','2',{roadAggravated:'yes',additionalCustody:'no',additionalLicense:'no'});assert.equal(no.complete,true);assert.equal(no.hasTerm,false);assert.deepEqual(fine(no),[5000,5000]);
  const yes=calc('ДК','2',{roadAggravated:'yes',additionalCustody:'yes',additionalLicense:'yes'});assert.equal(yes.complete,true);assert.deepEqual(term(yes),[20,20]);assert.ok(measure(yes,/лицензи/i,true));
});
test('Additional licensing, tow, confiscation and bail measures visible without mixing totals',()=>{
  for(const [code,num,rx,required] of [['ДК','1.1',/Эвакуация/,false],['ДК','7',/прав/,true],['ДК','7.1',/прав/,true],['ДК','28',/Изъятие/,false],['ДК','30',/Изъятие/,false],['АК','18',/Конфискация/,true],['АК','46',/Без права на выход под залог/,true]]){
    const r=calc(code,num);assert.equal(r.complete,true);assert.ok(measure(r,rx,required),code+' '+num);
  }
});
test('ДК3 checks established intoxication without requiring invented measuring instrument',()=>{
  const r=calc('ДК','3');let a=r.alternatives.find(x=>x.field==='intoxicationProven');assert.ok(a);assert.ok(!/прибор|тахометр|промилл/i.test(a.label));
  assert.equal(calc('ДК','3',{intoxicationProven:'no'}).termMax,0);
  const yes=calc('ДК','3',{intoxicationProven:'yes'});assert.equal(yes.complete,true);assert.equal(yes.termMax,30);assert.equal(yes.fineMax,600);
});
test('Default New Era UI avoids repeat/stage controls where no arithmetic choice is needed',()=>{
  const road=calc('ДК','1');assert.ok(!fields(road).includes('recurrence'));
  assert.ok(fields(calc('ДК','1',{}, {showRecurrence:true})).includes('recurrence'));
  assert.ok(fields(calc('АК','24')).includes('recurrence'));
  const x=calc('УК','6.1'),y=calc('УК','6.1',{stage:'attempt'});
  assert.ok(!fields(x).includes('stage'));assert.equal(x.sentMax,y.sentMax);
  assert.equal(calc('УК','6.1',{stage:'preparation'}).complete,false);
});

