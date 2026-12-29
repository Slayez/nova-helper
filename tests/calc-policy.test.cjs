const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../renderer/calc-policy.js');
const H = 'nova-sa', M = 'nova-mirage', N = 'nova-newera', R = 'rmrp';
const range = (min, max = min) => ({ min, max });
const bundles = {
  [H]: require('../data/bundle.json'), [M]: require('../data/nova-mirage/bundle.json'),
  [N]: require('../data/nova-newera/bundle.json'), [R]: require('../data/rmrp/bundle.json'),
};
function source(server, id, pattern) {
  const doc = bundles[server].docs.find(d => d.id === id);
  assert.ok(doc, 'source exists: ' + id);
  assert.match(doc.markdown, pattern);
  return doc;
}

test('four real server profiles, source refs and no arbitrary percentages', () => {
  for (const id of [H, M, N, R]) {
    const p = P.getPolicy(id);
    assert.equal(p.id, id);
    assert.equal(p.modifiers.arbitraryPercent, false);
    assert.ok(Object.isFrozen(p.criminal));
    for (const ref of p.criminal.source) {
      const doc = bundles[id].docs.find(d => d.id === ref.docId);
      assert.ok(doc);
      assert.equal(ref.url, doc.url);
    }
  }
  assert.equal(P.getPolicy('unknown').criminal.aggregation, 'manual');
  assert.equal(P.getCodePolicy('unknown', 'УК').manual, true);
});

test('Horizon actual full/partial terms and real venue ceilings, not IC-month ceilings', () => {
  source(H, '411152', /полного или частичного сложения/);
  source(H, '411152', /КПЗ допустимо до \(\(30 минут\)\)/);
  source(H, '411152', /Федеральная Тюрьма допустимо до \(\(50 минут\)\)/);
  assert.equal(P.getPolicy(H).criminal.aggregation, 'sum');
  assert.equal(P.getPolicy(H).criminal.termCapMonths, null);
  assert.deepEqual(P.horizonCustody(['regional','regional']), {venue:'regional',capMinutes:30});
  assert.deepEqual(P.horizonCustody(['regional','regional','regional']), {venue:'federal',capMinutes:50});
  assert.deepEqual(P.horizonCustody(['regional','federal']), {venue:'federal',capMinutes:50});
  assert.equal(P.horizonCustody(['regional', 'unknown']), null);
});
test('Horizon conversion preserves 1 year + 10 months = 60 min, never total IC months', () => {
  source(H, '411152', /Один месяц лишения свободы = \(\(3 минутам\)\)/);
  source(H, '411152', /Один год лишения свободы = \(\(30 минутам\)\)/);
  assert.deepEqual(P.termToRealMinutes(H, {years:1,months:10}), range(60));
  assert.deepEqual(P.termToRealMinutes(H, {months:range(4,7)}), range(12,21));
  assert.equal(P.termToRealMinutes(H, 22), null);
  assert.equal(P.termToRealMinutes(H, range(22)), null);
  assert.deepEqual(P.termToRealMinutes(H, null, range(20,45)), range(20,45));
});
test('Horizon criminal alternatives and employment ban only prison', () => {
  source(H, '411152', /По одному преступлению назначают либо штраф, либо лишение свободы/);
  source(H, '411152', /Если по всем статьям назначен только уголовный штраф, запрет/);
  const p = P.getPolicy(H);
  assert.equal(p.stars.onlyPrison,true);
  assert.deepEqual(p.stars.banDays, [0,5,10,15,20,27]);
  assert.deepEqual(P.criminalFineRange(H, 0, 'court'), range(12500,25000));
  assert.deepEqual(P.criminalFineRange(H, 3, 'prosecutor'), range(100000,135000));
  assert.deepEqual(P.criminalFineRange(H, 5, 'court'), range(155000,175000));
  assert.equal(P.criminalFineRange(H, 3, 'officer'), null);
  assert.equal(p.criminal.deal.fractionOfFineMin,0.5);
});
test('Horizon and Mirage road fines capped 50k; no fabricated New Era cap', () => {
  source(H, '411156', /не может превышать сумму в 50\.000\$/);
  source(M, '414969', /Общая сумма штрафов.*50\.000\$/);
  for(const id of [H,M]) assert.equal(P.getCodePolicy(id,'ДК').fineCap,50000);
  assert.equal(P.getCodePolicy(N,'ДК').fineCap,null);
  assert.equal(P.getCodePolicy(H,'АК').fineMax,50000);
  assert.equal(P.getCodePolicy(M,'АК').fineMax,50000);
  assert.equal(P.getCodePolicy(N,'АК').fineMin,5000);
});
test('Mirage criminal default absorption and same-jurisdiction conditional cap', () => {
  source(M,'414308', /менее строгое наказание поглощается более строгим/);
  source(M,'414308', /Общий срок лишения свободы при сложении не превышает 10 лет/);
  source(M,'414045', /наказание в виде лишения свободы избирается из наиболее тяжкой санкции/);
  const p=P.getPolicy(M);
  assert.equal(p.criminal.aggregation,'absorb');
  assert.equal(p.criminal.termCapMonths,120);
  assert.equal(p.criminal.prisonOverridesFine,true);
  assert.equal(P.validateMirageAggregation('absorb').ok,true);
  assert.equal(P.validateMirageAggregation('sum',{actor:'court',sameJurisdiction:false,reasonConfirmed:true}).ok,false);
  assert.equal(P.validateMirageAggregation('sum',{actor:'court',sameJurisdiction:true,reasonConfirmed:false}).ok,false);
  assert.equal(P.validateMirageAggregation('sum',{actor:'court',sameJurisdiction:true,reasonConfirmed:true}).termCapMonths,120);
  assert.equal(P.validateMirageAggregation('partial',{actor:'prosecutor',sameJurisdiction:true,reasonConfirmed:true}).ok,true);
  assert.equal(P.validateMirageAggregation('partial',{actor:'officer',sameJurisdiction:true,reasonConfirmed:true,newDuringDetention:true,kind:'prison'}).ok,false);
  assert.equal(P.validateMirageAggregation('sum',{actor:'officer',sameJurisdiction:true,reasonConfirmed:true,newDuringDetention:false,kind:'prison'}).ok,false);
  assert.equal(P.validateMirageAggregation('sum',{actor:'officer',sameJurisdiction:true,reasonConfirmed:true,newDuringDetention:true,kind:'fine'}).ok,false);
  assert.equal(P.validateMirageAggregation('sum',{actor:'officer',sameJurisdiction:true,reasonConfirmed:true,newDuringDetention:true,kind:'prison'}).ok,true);
  assert.equal(P.getArticlePolicy(M,'УК','17.3').countOnceWhenOfficerAggregation,true);
});
test('Mirage preparation and attempt: floor full year and lower minimum only when needed', () => {
  source(M,'414308', /За приготовление верхний предел составляет половину/);
  source(M,'414308', /За покушение верхний предел составляет три четверти/);
  assert.deepEqual(P.inchoateRange(M,range(48,60),'preparation'),range(24));
  assert.deepEqual(P.inchoateRange(M,range(36,48),'attempt'),range(36));
  assert.deepEqual(P.inchoateRange(M,range(12,48),'attempt'),range(12,36));
  assert.deepEqual(P.inchoateRange(M,range(1001,1501),'attempt','money'),range(1001,1125));
  assert.equal(P.getPolicy(M).modifiers.exceptionalMitigation.minimumPrisonMonths,12);
  assert.equal(P.termToRealMinutes(M,{years:4}),null);
  assert.equal(P.getCodePolicy(M,'АК').administrativeArrestAllowed,false);
});
test('explicit per-quantity fines, absent quantity needs manual choice', () => {
  source(H,'411153', /\$1\.000 за каждый килограмм сверх нормы/);
  source(M,'414310', /от \$500 до \$1\.000\*\* за килограмм сверх нормы/);
  assert.deepEqual(P.quantityFineRange(H,'АК','8.1',2),range(2000));
  assert.deepEqual(P.quantityFineRange(H,'АК','8.1',100),range(75000));
  assert.equal(P.quantityFineRange(H,'АК','8.1',null),null);
  assert.deepEqual(P.quantityFineRange(M,'АК','8.1',2.5),range(1250,2500));
  assert.deepEqual(P.quantityFineRange(M,'АК','8.1',0.1),range(100));
  assert.deepEqual(P.quantityFineRange(M,'АК','8.1',100),range(37500,75000));
  assert.equal(P.quantityFineRange(M,'АК','8.1',0),null);
});
test('New Era verified category, replacement fines, repeated offence conditions and conversion', () => {
  source(N,'412046', /1\.5\.\*\* В зависимости от характера/);
  source(N,'412046', /За совершение покушения на преступление применяется ответственность установленная, как за оконченное преступление/);
  source(N,'412046', /за преступления небольшой тяжести от 40\.000\$ до 60\.000\$/);
  source(N,'412045', /10 суток = 10 минут в КПЗ/);
  source(N,'412045', /лицо подлежит объявлению в розыск с приоритетом ★★ и административному аресту/);
  assert.equal(P.deriveStars(N,24),2);
  assert.equal(P.deriveStars(N,36),3);
  assert.equal(P.deriveStars(N,48),4);
  assert.equal(P.deriveStars(N,49),5);
  assert.equal(P.deriveStars(N,null),null);
  assert.deepEqual(P.inchoateRange(N,range(48,60),'attempt'),range(48,60));
  assert.equal(P.inchoateRange(N,range(48,60),'preparation'),null);
  assert.deepEqual(P.criminalFineRange(N,2,'officer'),range(40000,60000));
  assert.equal(P.criminalFineRange(N,4,'officer'),null);
  assert.deepEqual(P.criminalFineRange(N,4,'court'),range(100000,500000));
  assert.equal(P.getPolicy(N).criminal.termCapMonths,null);
  assert.equal(P.termToRealMinutes(N,{years:4}),null);
  assert.deepEqual(P.termToRealMinutes(N,{days:20},null,'АК'),range(20));
  assert.deepEqual(P.termToRealMinutes(N,{days:20},null,'ДК'),range(20));
  assert.equal(P.getCodePolicy(N,'ДК').repeatWanted,2);
  assert.deepEqual(P.getArticlePolicy(N,'АК','47').first,range(5000,50000));
  assert.deepEqual(P.getArticlePolicy(N,'АК','47').repeated,range(5000,100000));
  source(N,'412044', /за статьи 6, 6\.1, 6\.2 — штраф 20\.000\$/);
  for(const num of ['6','6.1','6.2'])assert.deepEqual(P.getArticlePolicy(N,'ДК',num).fineRange,range(20000));
});
test('RMRP actual IC cap, administrative arrest replacement, alternates and public-service doubling', () => {
  source(R,'58209', /не может превышать пятнадцати лет лишения свободы/);
  source(R,'58209', /срок административного ареста заменяется на один год лишения свободы/);
  source(R,'58229', /1 игровой день - 1 реальная минута/);
  source(R,'58229', /административный штраф накладывается в двойном размере/);
  assert.equal(P.getPolicy(R).criminal.termCapMonths,180);
  assert.equal(P.getCodePolicy(R,'АК').adminArrestToCriminalMonths,12);
  assert.equal(P.getPolicy(R).criminal.adminArrestConversionOnce,true);
  assert.equal(P.getCodePolicy(R,'АК').oneMainPunishment,true);
  assert.equal(P.getCodePolicy(R,'АК').sameItemRepeatForbidden,true);
  assert.deepEqual(P.getCodePolicy(R,'АК').govtEmployeeRule,{chapter:9,multiplier:2});
  assert.equal(P.getCodePolicy(R,'АК').aggravatingRule,'max-or-arrest');
  assert.deepEqual(P.termToRealMinutes(R,{days:14},null,'АК'),range(14));
  assert.equal(P.termToRealMinutes(R,{years:4}),null);
});
test('general provisions and unsupported articles are not самостоятельные sanctions', () => {
  for(const [id,c,n] of [[H,'УК','4.15'],[H,'ДК','6'],[M,'УК','2.7'],[M,'ДК','1.19.'],[M,'АК','4.1'],[N,'УК','1.5'],[R,'УК','30'],[R,'АК','4.7']])
    assert.equal(P.getArticlePolicy(id,c,n).eligible,false);
  assert.equal(P.getArticlePolicy(M,'УК','6.3').eligible,undefined);
  assert.equal(P.getArticlePolicy(M,'ПК','28').eligible,false);
});

test('New Era fact-dependent sanctions are explicit metadata, not defaults', () => {
  source(N,'412045', /Статья 21\.[\s\S]*?в случае отказа\/неисполнения штраф до 20\.000\$/);
  assert.equal(P.getArticlePolicy(N,'АК','21').condition,'refusedWarning');
  source(N,'412044', /10 суток ограничения свободы в случае принудительного выхода/);
  assert.deepEqual(P.getArticlePolicy(N,'ДК','2.1').conditionalCustody.term,range(10));
  assert.equal(P.getArticlePolicy(N,'ДК','2.1').conditionField,'forcedExit');
  source(N,'412044', /30 суток ограничения свободы в случае выявления состояния опьянения/);
  assert.deepEqual(P.getArticlePolicy(N,'ДК','3').conditionalCustody.term,range(30));
  source(N,'412044', /20 суток ограничения свободы в случае гибели пострадавшего от бездействия водителя/);
  assert.deepEqual(P.getArticlePolicy(N,'ДК','5').baselineFine,range(40000));
  source(N,'412044', /в случае наезда на пешехода — 25\.000\$/);
  assert.deepEqual(P.getArticlePolicy(N,'ДК','18').consequenceChoices[1].fine,range(25000));
});
