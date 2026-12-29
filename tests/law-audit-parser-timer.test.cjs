'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const law = require('../lib/law-parser');
const root = path.resolve(__dirname,'..');
const bundles = Object.fromEntries(['nova-sa','nova-mirage','nova-newera','rmrp'].map(server=>[server, JSON.parse(fs.readFileSync(path.join(root,'data',server==='nova-sa'?'':server,'bundle.json'),'utf8'))]));
function doc(server,id) {
  const d=bundles[server].docs.find(d=>String(d.id)===String(id));
  assert.ok(d,`fixture ${server}/${id}`);
  return {...d,parsed:law.parseDocument(d.markdown,{...d,server})};
}
function article(server,id,num) {
  const a=doc(server,id).parsed.articles.find(a=>a.num===String(num));
  assert.ok(a,`missing article ${id}/${num}`);
  return a;
}
test('recover all 78 official New Era mixed-language headings',()=>{
  let recovered=0;
  for (const [id,n] of [['412054',23],['412069',4],['412060',12],['412057',39]]) {
    const d=doc('nova-newera',id);
    const count=d.parsed.articles.filter(a=>/Стarticle/i.test(a.rawHeading)).length;
    assert.equal(count,n,id);
    recovered+=count;
  }
  assert.equal(recovered,78);
  assert.equal(doc('nova-newera','412054').parsed.articles.length,26);
});
test('Horizon typo ПК5.5.1 recovered without modifying raw material',()=>{
  const a=article('nova-sa','411154','5.5.1');
  assert.match(a.rawHeading,/Стать 5\.5\.1/);
  assert.match(a.source,/повторно разъяснить права/i);
});
test('Horizon ДК75 nested items stay within article and its fine',()=>{
  const d=doc('nova-sa','411156');
  const a=d.parsed.articles.find(a=>a.num==='75');
  assert.match(a.sourceContent,/2\.1\. Зона действия/);
  assert.match(a.sourceContent,/2\.2\. Зона действия/);
  assert.equal(a.fineRange.max,10000);
  assert.equal(d.parsed.articles.filter(x=>['2.1','2.2'].includes(x.num)&&x.chapter===a.chapter).length,0);
});
test('Horizon conditional ДК43 has its three tiers, no misleading fixed fine',()=>{
  const a=article('nova-sa','411156','43');
  assert.deepEqual(a.punishments,['Штраф в размере 2.500$','Штраф в размере 5.000$','Штраф до 10.000$']);
  assert.equal(a.fine,'');assert.ok(!a.fineRange);
  assert.match(a.sourceContent,/10, но не более 25/);
  assert.match(a.sourceContent,/26, но не более 40/);
  assert.match(a.sourceContent,/более 41/);
});
test('Horizon УК10.8 compensation remains full source and distinct from fine',()=>{
  const a=article('nova-sa','411152','10.8');
  assert.match(a.rawHeading,/возмещение нанесенного ущерба до 10\.000\$ или до 5 месяцев/);
  assert.match(a.punishment,/возмещение нанесенного ущерба до 10\.000\$ или до 5 месяцев/);
  assert.equal(a.fine,'');assert.ok(!a.fineRange);
});
test('RMRP official fragmented СПРП markers yield six correct parts',()=>{
  const a87=article('rmrp','58209','87'), a99=article('rmrp','58209','99');
  assert.deepEqual(a87.parts.filter(p=>/^87\.[123]$/.test(p.label)).map(p=>p.stars),[3,4,5]);
  assert.deepEqual(a99.parts.filter(p=>/^99\.[12]$/.test(p.label)).map(p=>p.stars),[6,6]);
  assert.equal(article('rmrp','58229','8.15').stars,2);
  assert.equal(law.countStarMarks('СПРП «★★**★**» или СПРП «★**★**»'),3);
  assert.equal(law.countStarMarks('★★ и ★★★'),3);
});

// Run the actual renderer timer section in an isolated clock/DOM harness: real
// production functions and source profiles, no server, disk state or network.
const source=fs.readFileSync(path.join(root,'renderer','app.js'),'utf8');
const timerCode=source.slice(source.indexOf('const TIMER_PROFILES ='),source.indexOf('async function ensureRightsLoaded()'));
function clockHarness(server) {
  let now=1_000_000;
  const messages=[];
  const nodes={timerBody:{innerHTML:''},timerClock:{textContent:'',classList:{toggle(){}}},timerMarks:{innerHTML:''},timerToggle:{},timerLockPause:{},timerMeta:{},mirandaMeta:{},timerMiranda:{},mirandaTitle:{}};
  const ctx=vm.createContext({
    serverId:()=>server, $:id=>nodes[id]||null, toast:m=>messages.push(m),
    escHtml:s=>String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;'),
    horizonMemoHtml:()=>'', Date:{now:()=>now},
    setInterval:()=>1, clearInterval(){}, document:{querySelectorAll:()=>[]}
  });
  const run=s=>vm.runInContext(s,ctx);
  run(timerCode); run('applyTimerProfile()');
  return {run, advance:seconds=>{now+=seconds*1000}, nodes,messages, get:expr=>JSON.parse(run('JSON.stringify('+expr+')'))};
}
const codeIds={'nova-sa':'411154','nova-mirage':'414045','nova-newera':'412042',rmrp:'58424'};
test('all actual timer checklist links and rights targets resolve in server PC',()=>{
  for (const [server,id] of Object.entries(codeIds)) {
    const h=clockHarness(server);
    const profile=h.get('currentTimerProfile()');
    const pc=doc(server,id).parsed.articles;
    for (const target of [profile.rightsTarget,profile.mirandaTarget]) assert.ok(pc.some(a=>a.num===target.num),server+' rights '+target.num);
    for (const c of Object.values(profile.checks)) {
      for (const step of c.steps) {
        let source=pc;
        if (step.code==='УПК') source=doc(server,'90218').parsed.articles;
        assert.ok(source.some(a=>a.num===String(step.num)),server+' checklist article '+step.num);
        for (const key of step.subs||[]) assert.ok(profile.subs[key],server+' missing timer '+key);
      }
    }
  }
});
test('New Era timers, current rights and two procedures appear in real renderer',()=>{
  const h=clockHarness('nova-newera'), p=h.get('currentTimerProfile()');
  assert.equal(p.rightsTarget.num,'2.7');assert.equal(p.mirandaTarget.num,'2.7');
  assert.equal(p.subs.lawyer.callSec,180);assert.equal(p.subs.lawyer.arriveSec,600);assert.equal(p.subs.lawyer.fromRequest,false);
  assert.equal(p.subs.prosecutor.callSec,600);assert.equal(p.subs.prosecutor.arriveSec,600);assert.equal(p.subs.prosecutor.fromRequest,false);
  assert.equal(p.subs.phone.callSec,180);assert.equal(p.subs.consult.callSec,600);assert.equal(p.subs.privateLawyer.callSec,600);
  assert.ok(p.checks.detain.steps.some(s=>/адвокат по этой процедуре не вызывается/i.test(s.t)&&s.num==='2.3'));
  h.run('renderTimer()');
  assert.match(h.nodes.timerBody.innerHTML,/ПК 2\.4 ч\. 3/);assert.match(h.nodes.timerBody.innerHTML,/Телефонный звонок/);
  assert.doesNotMatch(h.nodes.timerBody.innerHTML,/ПК 19 ч\. 1|ПК 17 ч\. 4/);
});
test('Horizon joint calls preserve first call; arrivals use own response and no double count',()=>{
  const h=clockHarness('nova-sa');
  assert.equal(h.run('startSubGroup("regular")'),true);
  assert.equal(h.run('subs.prosecutor.firstReqTs===subs.boss.firstReqTs'),true);
  h.advance(540);h.run('subAction("prosecutor","accept")');
  h.advance(60);h.run('subAction("boss","arrive")'); // arrival before response, exactly 10m
  assert.equal(h.run('subs.boss.phase'),'done');assert.equal(h.run('subs.boss.lateFinish'),false);
  assert.equal(h.run('subUsedSec("prosecutor")'),60);
  assert.equal(h.run('startSubGroup("regular")'),false);
  h.advance(540);h.run('subAction("prosecutor","arrive")');
  assert.equal(h.run('subs.prosecutor.lateFinish'),false);
  assert.equal(h.run('subReqSec(subs.prosecutor)'),1140);
});
test('Horizon ПК5.14 confirmed exception restores minutes since 10min response deadline and locks pauses',()=>{
  const h=clockHarness('nova-sa');
  h.run('setTimerRunning(true)'); h.advance(300); h.run('setTimerRunning(false); startSubGroup("regular")');
  h.advance(720);h.run('lockProceduralClock()');
  assert.equal(h.run('timerElapsed()'),420);
  h.advance(5);h.run('setTimerRunning(false)');
  assert.equal(h.run('timerRunning'),true);assert.equal(h.run('timerElapsed()'),425);
  h.run('resetTimer()');assert.equal(h.run('timerPauseLocked'),false);
  assert.equal(h.run('subs.prosecutor.phase'),'idle');
});
test('Horizon immunity independent absolute limit and joint publication cap',()=>{
  const h=clockHarness('nova-sa');
  h.run('renderTimer()'); assert.match(h.nodes.timerBody.innerHTML,/Особая процедура неприкосновенности/);
  h.run('subAction("immunityTotal","start"); setTimerRunning(true); startSubGroup("immunity")');
  h.advance(660); h.run('subAction("immunityStatus","accept")');
  assert.equal(h.run('subs.immunityStatus.lateCall'),true);
  h.advance(540);h.run('subTick()');
  assert.equal(h.run('subUsedSec("immunityStatus")'),600);
  assert.equal(h.run('subs.immunityStatus.firedArrive'),true);
  h.run('setTimerRunning(false)');h.advance(2400);h.run('subTick()');
  assert.equal(h.run('subPhaseSec(subs.immunityTotal)'),3600);
  assert.equal(h.run('subs.immunityTotal.firedCall'),true);
  assert.ok(h.run('timerElapsed()')<3600);
});
test('New Era 3+10 minute state lawyer timer and single-stage private/phone timers',()=>{
  const h=clockHarness('nova-newera');
  h.run('subAction("lawyer","start"); subAction("phone","start")');
  h.advance(170);h.run('subAction("lawyer","accept"); subAction("phone","accept")');
  assert.equal(h.run('subs.phone.phase'),'call'); // no fabricated answer stage
  h.advance(10);h.run('subAction("phone","arrive"); subAction("privateLawyer","start")');
  assert.equal(h.run('subReqSec(subs.phone)'),180);
  h.advance(590);h.run('subAction("lawyer","arrive")');
  assert.equal(h.run('subReqSec(subs.lawyer)'),770);
  assert.equal(h.run('subs.lawyer.lateFinish'),false);
  h.advance(11);h.run('subTick()');assert.equal(h.run('subs.privateLawyer.firedCall'),true);
});
test('Mirage ОГП answer limit 15, no invented arrival limit',()=>{
  const h=clockHarness('nova-mirage'),p=h.get('currentTimerProfile()');
  assert.equal(p.subs.prosecutor.callSec,900);assert.equal(p.subs.prosecutor.arriveSec,null);
  h.run('subAction("prosecutor","start")');h.advance(899);h.run('subAction("prosecutor","accept")');h.advance(1800);h.run('subTick()');
  assert.equal(h.run('subs.prosecutor.firedArrive'),false);
});
test('RMRP independent СК/прокуратура/руководство 5+10, ФСБ 5+5, absolute main clock',()=>{
  const h=clockHarness('rmrp');const p=h.get('currentTimerProfile()');
  assert.deepEqual([p.subs.fsb.callSec,p.subs.fsb.arriveSec],[300,300]);
  assert.equal(p.subs.lawyer.single,true);
  h.run('setTimerRunning(true); startSubGroup("regular"); subAction("fsb","start")');
  assert.equal(h.run('subs.investigator.firstReqTs===subs.prosecutor.firstReqTs&&subs.boss.firstReqTs===subs.prosecutor.firstReqTs'),true);
  h.advance(299);h.run('subAction("fsb","accept"); subAction("investigator","accept"); setTimerRunning(false)');
  h.advance(300);h.run('subAction("fsb","arrive"); subTick()');
  assert.equal(h.run('subs.fsb.lateFinish'),false);assert.equal(h.run('subs.investigator.firedArrive'),false);
  assert.equal(h.run('timerRunning'),true);assert.equal(h.run('timerElapsed()'),599);
});

test('subtimer idle cards show only limits and no fictitious call status',()=>{
  const h=clockHarness('nova-newera');
  for(const key of ['lawyer','privateLawyer','prosecutor','boss','phone','consult','boloVideo']){
    const d=h.get('subTimerDisplay('+JSON.stringify(key)+',SUB_DEFS['+JSON.stringify(key)+'],subs['+JSON.stringify(key)+'])');
    assert.equal(d.phase,'');assert.equal(d.clock,'');assert.ok(d.hint);
  }
  h.run('renderTimer()');assert.doesNotMatch(h.nodes.timerBody.innerHTML,/не вызван/);
});
test('subtimer displays true countdown, task-specific activity and meaningful completion',()=>{
  const h=clockHarness('nova-newera');
  h.run('subAction("lawyer","start"); subAction("phone","start"); subAction("consult","start"); subAction("boloVideo","start")');
  h.advance(30);
  assert.equal(h.get('subTimerDisplay("lawyer",SUB_DEFS.lawyer,subs.lawyer)').clock,'02:30');
  assert.equal(h.get('subTimerDisplay("phone",SUB_DEFS.phone,subs.phone)').phase,'Идёт звонок');
  assert.equal(h.get('subTimerDisplay("consult",SUB_DEFS.consult,subs.consult)').phase,'Идёт беседа');
  assert.equal(h.get('subTimerDisplay("boloVideo",SUB_DEFS.boloVideo,subs.boloVideo)').phase,'Просмотр видео');
  h.run('subAction("lawyer","accept"); subAction("phone","arrive")');h.advance(1);
  assert.equal(h.get('subTimerDisplay("lawyer",SUB_DEFS.lawyer,subs.lawyer)').clock,'09:59');
  assert.equal(h.get('subTimerDisplay("phone",SUB_DEFS.phone,subs.phone)').phase,'Звонок завершён');
  h.advance(600);
  const late=h.get('subTimerDisplay("lawyer",SUB_DEFS.lawyer,subs.lawyer)');
  assert.equal(late.clock,'+00:01');assert.equal(late.over,true);
});

test('New Era private lawyer uses one phone call; confirmed arrival timer starts at END of call',()=>{
  const h=clockHarness('nova-newera');
  h.run('subAction("privateLawyer","start")');
  assert.equal(h.run('subs.phone.phase'),'call');
  assert.equal(h.run('subs.privateLawyer.phase'),'idle');
  h.advance(30);h.run('subAction("privateLawyer","start")');
  assert.equal(h.run('subs.privateLawyer.confirmed'),true);
  assert.equal(h.run('subs.privateLawyer.phase'),'idle');
  h.advance(10);h.run('subAction("privateLawyer","arrive")');
  assert.equal(h.run('subs.phone.phase'),'done');
  assert.equal(h.run('subs.privateLawyer.phase'),'call');
  assert.equal(h.run('subs.privateLawyer.t0===subs.phone.endedAt'),true);
  assert.equal(h.run('subPhaseSec(subs.privateLawyer)'),0);
  h.advance(59);h.run('subAction("privateLawyer","arrive")');
  assert.equal(h.run('subs.privateLawyer.phase'),'done');
  h.run('subAction("phone","reset"); subAction("phone","start")');
  assert.equal(h.run('subs.phone.phase'),'done'); // no second phone call within same detention
});
test('Confirm accepted private counsel after call; countdown is backdated to actual end, not reset',()=>{
  const h=clockHarness('nova-newera');
  h.run('subAction("phone","start")');h.advance(80);h.run('subAction("phone","arrive")');
  h.advance(120);h.run('subAction("privateLawyer","start")');
  assert.equal(h.run('subPhaseSec(subs.privateLawyer)'),120);
  h.advance(480);h.run('subAction("privateLawyer","unavailable")');
  assert.equal(h.run('subs.privateLawyer.outcome'),'noArrival');
  assert.match(h.get('subTimerDisplay("privateLawyer",SUB_DEFS.privateLawyer,subs.privateLawyer)').hint,/процедура продолжается/);
});
test('Actual no-answer and confirmed unavailable decisions end the proper sub-timer without fictitious arrival',()=>{
  const h=clockHarness('nova-newera');
  h.run('subAction("lawyer","start")');h.advance(180);h.run('subAction("lawyer","unavailable")');
  assert.equal(h.run('subs.lawyer.outcome'),'noResponse');
  assert.match(h.get('subTimerDisplay("lawyer",SUB_DEFS.lawyer,subs.lawyer)').hint,/процедура продолжается/);
  h.run('startSubGroup("regular")');h.advance(5);h.run('subAction("prosecutor","unavailable")');
  assert.equal(h.run('subs.prosecutor.outcome'),'unavailable');
  assert.match(h.get('subTimerDisplay("prosecutor",SUB_DEFS.prosecutor,subs.prosecutor)').hint,/освободить/);
  assert.equal(h.run('subs.boss.phase'),'call');
});
