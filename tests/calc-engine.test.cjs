'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const parser=require('../lib/law-parser');
const policy=require('../renderer/calc-policy');
const {calculate}=require('../renderer/calc-engine');
const bundles={
 'nova-sa':require('../data/bundle.json'),
 'nova-mirage':require('../data/nova-mirage/bundle.json'),
 'nova-newera':require('../data/nova-newera/bundle.json'),
 rmrp:require('../data/rmrp/bundle.json')
};
const docs=new Map();
function article(server,docId,num){
 const d=bundles[server].docs.find(x=>x.id===docId);
 assert.ok(d,docId); const key=server+docId;
 if(!docs.has(key))docs.set(key,parser.parseDocument(d.markdown,{...d,server}).articles);
 const a=docs.get(key).find(x=>x.num===String(num));assert.ok(a,docId+' '+num);
 return {...a, id:docId+'#'+(a.id||num),docId,code:parser.codeFor(d.title).code,docType:'code'};
}
function calc(server,items,choices={},options={},flags={}){
 const itemChoices={};
 for(const [i,c] of Object.entries(choices))itemChoices[items[i].id]=c;
 return calculate({serverId:server,items,flags,policy,options:{...options,itemChoices}});
}
function H(id,n){return article('nova-sa',id,n);}
function M(n){return article('nova-mirage','414308',n);}
function N(id,n){return article('nova-newera',id,n);}
function R(id,n){return article('rmrp',id,n);}
test('Horizon road fines cap at 50k, fixed fine is not modified by arbitrary recurrence',()=>{
 let r=calc('nova-sa',[H('411156','19'),H('411156','20'),H('411156','21')]);assert.equal(r.fineMax,50000);assert.equal(r.fineMin,50000);
 r=calc('nova-sa',[H('411156','14')],{},{},{rec:true,recPct:25});assert.equal(r.fineMax,5000);assert.ok(r.warnings.some(x=>x.includes('процент')));
});
test('Horizon AK upper bound and compensation distinct',()=>{
 let r=calc('nova-sa',[H('411153','6.2')]);assert.deepEqual([r.fineMin,r.fineMax],[100,30000]);
 r=calc('nova-sa',[H('411153','7.5')]);assert.deepEqual([r.fineMin,r.fineMax],[100,20000]);assert.equal(r.compensation.length,1);
 r=calc('nova-sa',[H('411153','6.2')],{0:{amount:90}});assert.equal(r.complete,false);
});
test('Horizon range and up-to preserve bounds, custody venue cap distinct from IC years',()=>{
 let r=calc('nova-sa',[H('411152','10.11')]);assert.deepEqual([r.termMin,r.termMax,r.sentMin,r.sentMax],[12,21,4,7]);
 r=calc('nova-sa',[H('411152','9.1'),H('411152','10.2')]);assert.equal(r.execution.venue,'regional');assert.deepEqual([r.termMin,r.termMax,r.sentMax],[null,30,16]);
 r=calc('nova-sa',[H('411152','12.10')]);assert.equal(r.execution.venue,'federal');assert.deepEqual([r.termMax,r.sentMax],[50,24]);
 r=calc('nova-sa',[H('411152','9.1'),H('411152','10.2'),H('411152','7.2')]);assert.equal(r.execution.venue,'federal');assert.equal(r.termMax,50);
});
test('Horizon replacement fine requires authority, no prison ban when fine selected',()=>{
 const i=H('411152','6.2');
 let r=calc('nova-sa',[i],{0:{mode:'fine'}});assert.equal(r.complete,false);
 r=calc('nova-sa',[i],{0:{mode:'fine'}},{actor:'court'});assert.equal(r.complete,true);assert.deepEqual([r.fineMin,r.fineMax,r.banYears,r.hasSentence],[100000,135000,0,false]);
 r=calc('nova-sa',[i],{0:{mode:'fine'}},{actor:'officer'});assert.equal(r.complete,false);
 r=calc('nova-sa',[i],{0:{mode:'both'}});assert.equal(r.complete,false);
});
test('Horizon no invented general/repealed sanctions, per kilo needs quantity',()=>{
 let r=calc('nova-sa',[H('411152','11.3'),H('411152','4.15')]);assert.equal(r.complete,false);assert.equal(r.banYears,0);assert.equal(r.hasFine,false);
 const i=H('411153','8.1');r=calc('nova-sa',[i]);assert.equal(r.complete,false);
 r=calc('nova-sa',[i],{0:{quantity:4}});assert.equal(r.fineMax,4000);
 r=calc('nova-sa',[i],{0:{quantity:100}});assert.equal(r.fineMax,75000);
});
test('Mirage absorption and stage reduction',()=>{
 let r=calc('nova-mirage',[M('17.5'),M('17.8')]);assert.deepEqual([r.sentMin,r.sentMax],[36,48]);
 r=calc('nova-mirage',[M('17.8')],{0:{stage:'preparation'}});assert.deepEqual([r.sentMin,r.sentMax],[24,24]);assert.equal(r.hasTerm,false);
});
test('Mirage known federal + regional cannot be overridden by same-jurisdiction affirmation',()=>{
 const r=calc('nova-mirage',[M('7.1'),M('19')],{},{aggregation:'full',actor:'court',sameJurisdiction:'yes',reasonConfirmed:'yes'});
 assert.equal(r.complete,false);assert.ok(r.errors.length);assert.equal(r.sentMax,60);
});
test('Mirage legitimate aggregation requires actor, cause, jurisdiction and has 10 year cap',()=>{
 const items=[{id:'a',num:'7.1',code:'УК',docType:'code',tag:'Федеральная',punishment:'Лишение свободы',sentence:{min:60,max:84},stars:5},{id:'b',num:'7.2',code:'УК',docType:'code',tag:'Федеральная',punishment:'Лишение свободы',sentence:{min:60,max:84},stars:5}];
 let r=calc('nova-mirage',items,{},{aggregation:'full',actor:'court',sameJurisdiction:'yes',reasonConfirmed:'yes'});assert.equal(r.complete,true);assert.deepEqual([r.sentMin,r.sentMax],[120,120]);
 r=calc('nova-mirage',items,{},{aggregation:'partial',actor:'officer',sameJurisdiction:'yes',reasonConfirmed:'yes',newDuringDetention:'yes'});assert.equal(r.complete,false);
});
test('Mirage per-kilogram range and invalid both alternative',()=>{
 let i=article('nova-mirage','414310','8.1');let r=calc('nova-mirage',[i],{0:{quantity:2}});assert.deepEqual([r.fineMin,r.fineMax],[1000,2000]);
 i=M('15.7');r=calc('nova-mirage',[i],{0:{partId:i.parts[0].id,mode:'both'}},{actor:'officer'});assert.equal(r.complete,false);
});
test('New Era severity from original term and fine authorization',()=>{
 const i=N('412046','6.1');
 let r=calc('nova-newera',[i]);assert.equal(r.maxStars,4);assert.equal(r.sentMax,48);assert.equal(r.hasTerm,false);
 r=calc('nova-newera',[i],{0:{mode:'fine'}},{actor:'officer'});assert.equal(r.complete,false);
 r=calc('nova-newera',[i],{0:{mode:'fine'}},{actor:'prosecutor'});assert.equal(r.complete,true);assert.deepEqual([r.fineMin,r.fineMax],[100000,500000]);assert.equal(r.hasSentence,false);
});
test('New Era administrative days, conditional warning and repeated article',()=>{
 let r=calc('nova-newera',[N('412045','17')]);assert.equal(r.termMax,20);
 let i=N('412045','21');r=calc('nova-newera',[i]);assert.equal(r.complete,false);
 r=calc('nova-newera',[i],{0:{refusedWarning:'no'}});assert.equal(r.hasFine,false);
 r=calc('nova-newera',[i],{0:{refusedWarning:'yes'}});assert.deepEqual([r.fineMin,r.fineMax],[5000,20000]);
 i=N('412045','24');r=calc('nova-newera',[i],{0:{recurrence:'repeat'}});assert.equal(r.termMax,20);assert.equal(r.hasFine,false);
 i=N('412045','47');r=calc('nova-newera',[i],{0:{recurrence:'garbage'}},{actor:'court'});assert.equal(r.complete,false);
 r=calc('nova-newera',[i],{0:{recurrence:'repeat'}},{actor:'court'});assert.equal(r.fineMax,100000);
});
test('New Era road shared sanction and conditions, no automatic extra arrest',()=>{
 let r=calc('nova-newera',[N('412044','6'),N('412044','6.1')]);assert.equal(r.fineMax,20000);
 let i=N('412044','2.1');r=calc('nova-newera',[i]);assert.equal(r.complete,false);
 r=calc('nova-newera',[i],{0:{forcedExit:'no'}});assert.equal(r.hasTerm,false);assert.equal(r.fineMax,5000);
 r=calc('nova-newera',[i],{0:{forcedExit:'yes'}});assert.equal(r.termMax,10);assert.equal(r.fineMax,5000);
 i=N('412044','5');r=calc('nova-newera',[i],{0:{deathFromInaction:'no'}});assert.equal(r.hasTerm,false);
 i=N('412044','18');r=calc('nova-newera',[i],{0:{road18Severity:'collision'}});assert.equal(r.fineMax,25000);
});
test('RMRP criminal cap and replacement of administrative arrest once',()=>{
 const prison={id:'p',num:'40',code:'УК',docType:'code',punishment:'лишение свободы',sentence:{min:96,max:120},stars:5};
 const other={...prison,id:'q',num:'41'};
 const a={id:'a',num:'8.2',code:'АК',docType:'code',punishment:'Административный арест 7 суток',term:{min:7,max:7}};
 let r=calc('rmrp',[prison,other]);assert.equal(r.sentMax,180);
 r=calc('rmrp',[prison,a]);assert.deepEqual([r.sentMin,r.sentMax],[108,132]);assert.equal(r.hasTerm,false);
});
test('RMRP explicit alternative one main, fine ranges and govt chapter IX',()=>{
 let i=R('58229','8.1');let r=calc('rmrp',[i],{0:{mode:'both'}});assert.equal(r.complete,false);
 r=calc('rmrp',[R('58229','10.1')]);assert.deepEqual([r.fineMin,r.fineMax],[100000,300000]);
 i=R('58229','9.1');r=calc('rmrp',[i],{0:{partId:i.parts[0].id,mode:'fine',specialDoubling:'yes'}});assert.equal(r.fineMax,60000);
});
test('Unknown profile does not produce a legal estimate',()=>assert.equal(calc('unknown',[]).complete,false));

test('Horizon wanted stars use exact ten-minute boundaries and five-star ceiling',()=>{
 const {wantedStarsFromMinutes}=require('../renderer/calc-engine');
 for(const [minutes,stars] of [[0,0],[1,1],[10,1],[11,2],[20,2],[30,3],[50,5],[60,5],[null,null],[-1,null],['',null],[Infinity,null]]) {
   assert.equal(wantedStarsFromMinutes(minutes),stars,'minutes: '+minutes);
 }
});
test('Horizon wanted stars use actual post-cap execution range and separate government ban',()=>{
 let r=calc('nova-sa',[H('411152','10.11')]);assert.deepEqual([r.wantedMin,r.wantedMax],[2,3]);
 r=calc('nova-sa',[H('411152','9.1'),H('411152','10.2')]);assert.deepEqual([r.wantedMin,r.wantedMax],[null,3]);assert.equal(r.maxStars,1);assert.equal(r.banYears,5);
 r=calc('nova-sa',[H('411152','12.10')]);assert.deepEqual([r.wantedMin,r.wantedMax],[5,5]);assert.equal(r.maxStars,3);assert.equal(r.banYears,15);
 r=calc('nova-sa',[H('411152','6.2')],{0:{mode:'fine'}},{actor:'court'});assert.deepEqual([r.wantedMin,r.wantedMax],[0,0]);assert.equal(r.banYears,0);
 r=calc('nova-sa',[H('411153','6.2')]);assert.deepEqual([r.wantedMin,r.wantedMax],[0,0]);
 r=calc('nova-sa',[H('411152','6.2')],{0:{mode:'fine'}});assert.deepEqual([r.wantedMin,r.wantedMax],[null,null]);
 r=calc('nova-mirage',[M('17.5')]);assert.deepEqual([r.wantedMin,r.wantedMax],[3,3]);
 r=calc('nova-newera',[N('412046','6.1')]);assert.deepEqual([r.wantedMin,r.wantedMax],[4,4]);
 r=calc('rmrp',[R('58229','10.1')]);assert.deepEqual([r.wantedMin,r.wantedMax],[null,null]);
});

test('Mirage and New Era use real-minute wanted rule independently of legal priority',()=>{
 let r=calc('nova-newera',[N('412045','17')],{},{wantedMinutes:50});
 assert.deepEqual([r.termMin,r.termMax,r.wantedMin,r.wantedMax,r.wantedSource],[20,20,2,2,'calculated']);
 const m=M('17.5');
 r=calc('nova-mirage',[m]);assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource,r.wantedExecutionMax],[3,3,'category',30]);assert.equal(r.hasTerm,false);
 assert.ok(!r.alternatives.some(a=>a.field==='wantedMinutes'));
 r=calc('nova-mirage',[m],{},{wantedMinutes:30});
 assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[3,3,'category']);assert.equal(r.hasTerm,false);assert.equal(r.sentMax,36);assert.equal(r.maxStars,3);
 const n=N('412046','6.1');r=calc('nova-newera',[n],{},{wantedMinutes:'30'});
 assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[4,4,'category']);assert.equal(r.maxStars,4);assert.equal(r.hasTerm,false);assert.equal(r.sentMax,48);
 r=calc('nova-newera',[n],{},{wantedMinutes:60});assert.deepEqual([r.wantedMin,r.wantedMax],[4,4]);
 r=calc('nova-newera',[n],{},{wantedMinutes:0});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[4,4,'category']);
});
test('Manual wanted minutes require explicit bounded integer and never affect known term, fine or RMRP',()=>{
 const n={id:'open-ic',num:'17.5',code:'УК',docType:'code',punishment:'Лишение свободы',sentence:{min:24,max:null},stars:0};for(const invalid of [-1,1.5,1441,'abc','1e2',true]){
  const r=calc('nova-newera',[n],{},{wantedMinutes:invalid});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[null,null,null]);assert.ok(r.warnings.some(w=>w.includes('0 до 1440')));
 }
 let r=calc('nova-newera',[n],{},{wantedMinutes:''});assert.deepEqual([r.wantedMin,r.wantedMax],[null,null]);assert.ok(!r.warnings.some(w=>w.includes('0 до 1440')));
 r=calc('nova-newera',[N('412046','6.1')],{0:{mode:'fine'}},{actor:'court',wantedMinutes:50});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[0,0,'fine-only']);assert.ok(!r.alternatives.some(a=>a.field==='wantedMinutes'));
 r=calc('nova-mirage',[article('nova-mirage','414310','7.3')],{},{wantedMinutes:50});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[0,0,'fine-only']);
 r=calc('rmrp',[R('58229','10.1')],{},{wantedMinutes:30});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[null,null,null]);assert.ok(!r.alternatives.some(a=>a.field==='wantedMinutes'));
 r=calc('nova-sa',[H('411152','12.10')],{},{wantedMinutes:1});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource],[5,5,'calculated']);
});

test('Actual Nova game confinement follows category priority, maximum 50 minutes, without rewriting explicit IC/OOC terms',()=>{
 let r=calc('nova-mirage',[M('6.3')],{},{wantedMinutes:1});
 assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax,r.wantedSource],[5,5,50,'category']);assert.equal(r.hasTerm,false);assert.equal(r.sentMax,60);
 r=calc('nova-newera',[N('412046','6.2')],{},{wantedMinutes:1});
 assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax],[5,5,50]);assert.equal(r.sentMax,60);
 const n=N('412046','6.1'), a=N('412045','17');
 r=calc('nova-newera',[n,a]);assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax],[4,4,40]);assert.equal(r.byCode['АК'].tMax,20);assert.equal(r.hasTerm,false);
 const explicit={id:'explicit-21',num:'17',code:'АК',docType:'code',punishment:'ограничение свободы 21 сутки',term:{min:21,max:21},stars:2};
 r=calc('nova-newera',[explicit]);assert.equal(r.termMax,21);assert.equal(r.wantedMax,3);assert.equal(r.wantedExecutionMax,30);
 const long={...explicit,id:'explicit-long',term:{min:60,max:60}};
 r=calc('nova-newera',[n,long]);assert.equal(r.wantedMax,5);assert.equal(r.wantedExecutionMax,50);assert.equal(r.byCode['АК'].tMax,60);
 r=calc('nova-mirage',[M('17.5'),M('19')]);assert.equal(r.wantedMax,3);assert.equal(r.wantedExecutionMax,30);assert.equal(r.sentMax,36);
 r=calc('nova-mirage',[M('7.1'),M('19')],{},{aggregation:'full',actor:'court',sameJurisdiction:'yes',reasonConfirmed:'yes',wantedMinutes:60});assert.equal(r.complete,false);assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax],[null,null,null]);
});
test('No-category manual fallback remains optional and capped separately from legal term',()=>{
 const m={id:'unknown-priority',num:'17.5',code:'УК',docType:'code',punishment:'Лишение свободы',sentence:{min:24,max:36},stars:0};
 let r=calc('nova-mirage',[m]);assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedSource,r.wantedExecutionMax],[null,null,null,null]);
 assert.ok(r.alternatives.some(a=>a.key==='@global'&&a.field==='wantedMinutes'&&a.kind==='number'&&a.required===false));
 r=calc('nova-mirage',[m],{},{wantedMinutes:30});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax,r.wantedSource],[3,3,30,'manual']);assert.equal(r.hasTerm,false);
 const n={...m,id:'open-ic',sentence:{min:24,max:null}};
 r=calc('nova-newera',[n],{},{wantedMinutes:31});assert.deepEqual([r.wantedMin,r.wantedMax,r.wantedExecutionMax,r.wantedSource],[4,4,40,'manual']);
 r=calc('nova-sa',[H('411152','12.10')]);assert.equal(r.wantedExecutionMax,null);
 r=calc('rmrp',[R('58229','10.1')]);assert.equal(r.wantedExecutionMax,null);
});

test('New Era arithmetic aggregate warning appears only for two or more custody episodes',()=>{
 const a=N('412046','6.1'), b=N('412046','6.2');
 const hasWarning=r=>r.warnings.some(w=>w.includes('показана арифметическая сумма'));
 assert.equal(hasWarning(calc('nova-newera',[a])),false);
 assert.equal(hasWarning(calc('nova-newera',[a,b])),true);
 assert.equal(hasWarning(calc('nova-newera',[a,b],{1:{mode:'fine'}},{actor:'court'})),false);
});