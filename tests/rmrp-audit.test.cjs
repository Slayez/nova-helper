const test=require('node:test');
const assert=require('node:assert/strict');
const parser=require('../lib/law-parser');
const engine=require('../renderer/calc-engine');
const policy=require('../renderer/calc-policy');
const bundle=require('../data/rmrp/bundle.json');
const cache=new Map();
function entry(id,num,code) {
  if(!cache.has(id)){
    const doc=bundle.docs.find(d=>String(d.id)===id);
    cache.set(id,parser.parseDocument(doc.markdown,{...doc,server:'rmrp'}).articles);
  }
  const a=cache.get(id).find(a=>String(a.num)===num);
  assert.ok(a,id+'/'+num);
  return {...a,docId:id,code,docType:'laws'};
}
const U=n=>entry('58209',n,'УК'), A=n=>entry('58229',n,'АК');
function calculate(items,opts={},choices={}){
  const itemChoices={};
  for(const [idx,ch] of Object.entries(choices)){
    const a=items[+idx];
    itemChoices[a.id]=ch;
  }
  return engine.calculate({serverId:'rmrp',policy,items,options:{...opts,itemChoices}});
}
const proc=(rmrpProcedure,rmrpSubject='ordinary',extra={})=>({rmrpProcedure,rmrpSubject,...extra});
const contains=(r,re)=>r.additionalMeasures.some(m=>re.test(m.text));
const selectPart=(e,label)=>e.parts.find(x=>x.label===label).id;
test('default statutory calculation is separate from unchecked authorization',()=>{
  const r=calculate([U('69')]);
  assert.equal(r.complete,true);assert.equal(r.sentMax,180);assert.equal(r.authorized,null);
  assert.equal(r.authorityStatus,'notChecked');
  assert.ok(r.warnings.some(w=>w.includes('право конкретного сотрудника')));
});
test('explicit court-only title: officer denied, court authorized; statutory totals preserved',()=>{
  let r=calculate([U('50')],proc('officer'),{0:{mode:'fine'}});
  assert.equal(r.fineMin,200000);assert.equal(r.authorized,false);assert.equal(r.authorityStatus,'denied');
  r=calculate([U('69')],proc('officer'));assert.equal(r.sentMax,180);assert.equal(r.authorized,false);
  r=calculate([U('50')],proc('court'),{0:{mode:'fine'}});assert.equal(r.authorized,true);
});
test('PK 13.3-4 transfer to FSB and 5+5 wait; fallback does not erase transfer obligation',()=>{
  let r=calculate([U('53')],proc('officer'));
  assert.equal(r.sentMin,96);assert.equal(r.authorityStatus,'transferRequired');assert.equal(r.authorized,false);
  assert.ok(contains(r,/5 минут на ответ.*5 на прибытие/));
  r=calculate([U('53')],proc('officer','ordinary',{rmrpTransfer:'arrived'}));
  assert.equal(r.authorized,false);
  r=calculate([U('53')],proc('officer','ordinary',{rmrpTransfer:'unavailable'}));
  assert.equal(r.authorized,true);assert.ok(contains(r,/передачей уголовного/));
  r=calculate([U('53')],proc('federalSecurity'));assert.equal(r.authorized,true);
});
test('PK 13.2 ordinary officer permitted listed article, unlisted not assumed',()=>{
  const r=calculate([U('39')],proc('officer'));assert.equal(r.authorized,true);
  const u=calculate([U('99')],proc('officer'),{0:{partId:selectPart(U('99'),'99.1')}});
  assert.equal(u.authorized,false);assert.equal(u.authorityStatus,'pending');
});
test('PK12.7 protected subject fine precedence and refusal handling',()=>{
  const e=U('43');
  let r=calculate([e],{rmrpSubject:'governmentEmployee'},{0:{mode:'custody'}});
  assert.equal(r.hasSentence,false);assert.equal(r.fineMin,20000);
  r=calculate([e],{rmrpSubject:'governmentEmployee'},{0:{rmrpFineRefused:'yes'}});
  assert.equal(r.complete,false);assert.equal(r.hasSentence,false);
  // 49.2 belongs to PK 12.5; identify correct part and allow statutory
  // alternative only if the article actually exposes fine + custody.
  const a=U('49'),p=a.parts.find(x=>x.label==='49.2');
  assert.ok(p);
  if(p.fineRange&&p.sentence){
    r=calculate([a],{rmrpSubject:'advocate'},{0:{partId:p.id,rmrpFineRefused:'yes'}});
    assert.equal(r.hasSentence,true);assert.ok(contains(r,/прекращению статуса|прекращение статуса/));
  }
});
test('PK12.5-12.11 actual custody dismissal list and protected heads',()=>{
  let r=calculate([U('39')],{rmrpSubject:'governmentEmployee'});
  assert.equal(r.sentMin,48);assert.ok(contains(r,/подлежит увольнению/));
  r=calculate([U('39')],{rmrpSubject:'protectedGovHead'});
  assert.ok(contains(r,/только в судебном порядке/));
  r=calculate([U('54')],{rmrpSubject:'advocate'});
  assert.ok(contains(r,/прекращению статуса/));
  const e=U('63');
  r=calculate([e],{rmrpSubject:'governmentEmployee'},{0:{partId:selectPart(e,'63.1')}});
  assert.ok(contains(r,/увольнение.*не допускается/));
  r=calculate([e],{rmrpSubject:'governmentEmployee'},{0:{partId:selectPart(e,'63.4')}});
  assert.ok(contains(r,/подлежит увольнению/));
});
test('PK12.9 protected subject SK decision and prosecutor approval/refusal',()=>{
  let r=calculate([U('39')],proc('officer','governmentEmployee',{rmrpDuty:'onDuty'}));
  assert.equal(r.authorityStatus,'transferRequired');assert.equal(r.authorized,false);
  r=calculate([U('39')],proc('sk','governmentEmployee',{rmrpDuty:'onDuty',rmrpProsecutorApproval:'approved'}));
  assert.equal(r.authorized,true);
  r=calculate([U('39')],proc('sk','governmentEmployee',{rmrpDuty:'onDuty',rmrpProsecutorApproval:'refused'}));
  assert.equal(r.authorized,false);assert.ok(contains(r,/Прекратить задержание/));
  r=calculate([U('39')],proc('prosecutor','advocate',{rmrpDuty:'offDuty',rmrpSkAbsent:'yes'}));
  assert.equal(r.authorized,true);
  r=calculate([U('39')],proc('prosecutor','advocate',{rmrpDuty:'offDuty',rmrpSkAbsent:'no'}));
  assert.equal(r.authorized,false);
});
test('AK 8.9/8.10 officials ten salaries, unknown salary cannot compute',()=>{
  for(const n of ['8.9','8.10']){
    const a=A(n);
    let r=calculate([a],{rmrpSubject:'governmentEmployee'});
    assert.equal(r.complete,false);assert.equal(r.hasFine,false);
    const extra=n==='8.9'?{rmrpExemption:'no'}:{};
    r=calculate([a],{rmrpSubject:'governmentEmployee'},{0:{...extra,rmrpSalary:5000}});
    assert.equal(r.fineMin,50000);assert.equal(r.fineMax,50000);assert.ok(contains(r,/10 окладов/));
    r=calculate([a],{rmrpSubject:'ordinary'},{0:extra});assert.deepEqual([r.fineMin,r.fineMax],[10000,20000]);
  }
});
test('AK organization fines retain payer, do not sum with fines of physical person',()=>{
  let r=calculate([A('6.2')]);assert.deepEqual([r.fineMin,r.fineMax],[50000,90000]);
  assert.equal(r.items[0].payer,'medicalOrganization');assert.equal(r.finePayer,'medicalOrganization');
  r=calculate([A('6.5'),A('5.2')]);
  assert.deepEqual([r.fineMin,r.fineMax],[10000,20000]);
  assert.equal(r.separateFines.length,1);assert.equal(r.separateFines[0].payer,'governmentOrganization');
  assert.ok(contains(r,/Отдельный штраф организации/));
});
test('AK refusal of fine forces arrest, fixed sanctions do not ask redundant aggravation',()=>{
  let r=calculate([A('8.1')],{},{0:{mode:'fine',rmrpFineRefused:'yes'}});
  assert.equal(r.hasFine,false);assert.equal(r.termMin,7);
  r=calculate([A('5.5')]);assert.equal(r.termMin,14);
  assert.ok(!r.alternatives.some(x=>x.field==='adminAggravating'));
});
test('AK chapter IX fine requires traffic authority; CODD exact list',()=>{
  const e=A('9.1'),partId=e.parts[0].id;
  let r=calculate([e],proc('officer'),{0:{partId}});
  assert.equal(r.fineMin,30000);assert.equal(r.authorized,false);
  r=calculate([e],proc('trafficPolice'),{0:{partId}});assert.equal(r.authorized,true);
  r=calculate([e],proc('codd'),{0:{partId}});assert.equal(r.authorized,false);
  r=calculate([A('9.9')],proc('codd'));assert.equal(r.authorized,true);
  r=calculate([A('9.9')],proc('trafficPolice','governmentEmployee'));
  assert.equal(r.fineMin,50000);
});
test('explicit immunity/exemption branches block charge rather than manufacture penalty',()=>{
  for(const e of [U('86-2'),A('9.4'),U('79'),A('8.12')]){
    let r=calculate([e]);assert.equal(r.complete,false);
    r=calculate([e],{},{0:{rmrpExemption:'yes'}});
    assert.equal(r.hasFine,false);assert.equal(r.hasTerm,false);assert.equal(r.hasSentence,false);
    assert.ok(r.excludedKeys.includes(e.id));
  }
});
test('qualitative license measure and weapons law additional measures',()=>{
  let r=calculate([A('9.2')],{},{0:{mode:'other'}});
  assert.equal(r.hasFine,false);assert.ok(contains(r,/лишение права на управление/));
  const a=U('63');
  r=calculate([a],{},{0:{partId:selectPart(a,'63.1')}});
  assert.ok(contains(r,/аннулирование лицензии/));
});
test('candidate immunity and judge special procedure not assumed away',()=>{
  let r=calculate([U('43')],proc('officer','candidate'),{0:{mode:'fine'}});
  assert.equal(r.authorized,false);assert.equal(r.authorityStatus,'denied');
  r=calculate([U('39')],proc('officer','judge'));assert.equal(r.authorized,false);
  assert.ok(contains(r,/Судья неприкосновенен/));
});
