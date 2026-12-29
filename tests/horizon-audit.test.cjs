'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const parser=require('../lib/law-parser');
const policy=require('../renderer/calc-policy');
const {calculate}=require('../renderer/calc-engine');
const bundle=require('../data/bundle.json');
const docs=new Map();
function article(docId,num,episodeId){
 const d=bundle.docs.find(x=>x.id===docId);assert.ok(d);
 if(!docs.has(docId))docs.set(docId,parser.parseDocument(d.markdown,{...d,server:'nova-sa'}).articles);
 const a=docs.get(docId).find(x=>x.num===String(num));assert.ok(a);
 return {...a,id:docId+'#'+a.id,docId,code:parser.codeFor(d.title).code,docType:'code',episodeId};
}
function calc(items,choices={},options={}){
 return calculate({serverId:'nova-sa',items,policy,options:{...options,itemChoices:Object.fromEntries(Object.entries(choices).map(([at,c])=>[items[at].id,c]))}});
}
const uk=(num)=>article('411152',num),ak=(num)=>article('411153',num),dk=(num,episode)=>article('411156',num,episode);
test('DK12/13 exclusivity, separate actual episodes and exemption',()=>{
 assert.equal(calc([dk('12'),dk('13')]).fineMax,15000);
 assert.equal(calc([dk('12','A'),dk('13','B')]).fineMax,40000);
 let r=calc([dk('12'),dk('13')],{0:{registrationException:'yes'}});
 assert.equal(r.complete,true);assert.equal(r.hasFine,false);
 r=calc([dk('13')],{0:{registrationException:'yes'}});assert.equal(r.hasFine,false);
});
test('DK43 requires established category without requiring speed instrument',()=>{
 const a=dk('43');
 let r=calc([a]);assert.equal(r.complete,false);assert.equal(r.hasFine,false);
 for(const [c,min,max] of [['low',2500,2500],['medium',5000,5000],['high',null,10000]]){
  r=calc([a],{0:{speedCategory:c}});assert.equal(r.complete,true);assert.deepEqual([r.fineMin,r.fineMax],[min,max]);
 }
 for(const c of ['manual','invented']){r=calc([a],{0:{speedCategory:c}});assert.equal(r.complete,false);assert.equal(r.hasFine,false);}
 assert.ok(!r.alternatives.some(x=>x.kind==='number'&&x.field.includes('speed')));
});
test('DK75 parking sanction retained independently of nested subparagraph parser metadata',()=>{
 const r=calc([dk('75')]);assert.equal(r.complete,true);assert.equal(r.fineMax,10000);
});
test('UK10.8 compensation is not government fine and excludes custody/ban/wanted',()=>{
 const a=uk('10.8');let r=calc([a]);assert.equal(r.complete,false);
 r=calc([a],{0:{mode:'compensation'}});assert.equal(r.complete,true);assert.equal(r.hasFine,false);assert.equal(r.hasTerm,false);assert.equal(r.wantedMax,0);assert.equal(r.banYears,0);assert.equal(r.compensation[0].max,10000);
 r=calc([a],{0:{mode:'compensation',compensationAmount:9000}});assert.equal(r.compensation[0].min,9000);assert.equal(r.compensation[0].max,9000);
 r=calc([a],{0:{mode:'compensation',compensationAmount:15000}});assert.equal(r.complete,false);
 r=calc([a],{0:{mode:'custody'}});assert.equal(r.complete,true);assert.deepEqual([r.sentMin,r.sentMax,r.termMin,r.termMax],[null,5,null,15]);assert.equal(r.compensation.length,0);
 r=calc([a],{0:{mode:'fine'}},{actor:'court'});assert.equal(r.complete,false);
});
test('UK4.11(2) court deal half minimum only on confirmed deal; normal fine unchanged',()=>{
 const a=uk('6.2');
 let r=calc([a],{0:{mode:'deal',dealConfirmed:'yes'}},{actor:'court'});assert.equal(r.complete,true);assert.deepEqual([r.fineMin,r.fineMax,r.banYears],[50000,50000,0]);
 for(const [actor,dealConfirmed] of [['prosecutor','yes'],['court','no'],['court','']]) assert.equal(calc([a],{0:{mode:'deal',dealConfirmed}},{actor}).complete,false);
 r=calc([a],{0:{mode:'fine'}},{actor:'court'});assert.deepEqual([r.fineMin,r.fineMax],[100000,135000]);
});
test('UK1.5 unchanged penalty for preparation and attempt; ambiguous venue with <=30 min need not block',()=>{
 const a=uk('11.1');
 let r=calc([a]);assert.equal(r.complete,true);assert.equal(r.wantedMax,3);assert.equal(r.execution.venue,null);
 for(const stage of ['attempt','preparation']){r=calc([a],{0:{stage}});assert.equal(r.complete,true);assert.equal(r.termMax,24);}
});
test('AK8.1 statutory minimum 100, specific cap 75000; quantity not invented',()=>{
 const a=ak('8.1');
 let r=calc([a],{0:{quantity:0.05}});assert.equal(r.complete,true);assert.equal(r.fineMax,100);
 assert.equal(calc([a],{0:{quantity:100}}).fineMax,75000);
 r=calc([a]);assert.equal(r.complete,false);assert.equal(r.hasFine,false);
 assert.ok(calc([a],{0:{quantity:4}}).authorities[0].text.includes('не FIB'));
});
test('AK6.8 equal sanction parts optional and collection authority separate',()=>{
 let r=calc([ak('6.8')]);assert.equal(r.complete,true);assert.equal(r.fineMax,25000);
 assert.ok(!r.alternatives.some(x=>x.field==='partId'&&x.required));
 r=calc([ak('9.1'),ak('9.2')]);assert.equal(r.complete,true);assert.equal(r.fineMax,35000);assert.ok(r.authorities.some(x=>x.text.includes('взимается')));
});
test('DK17/17.1 mandatory license seizure; three distinct road articles discretionary',()=>{
 let r=calc([dk('17'),dk('17.1'),dk('14')]);assert.equal(r.complete,true);
 assert.equal(r.additionalMeasures.filter(x=>x.required).length,2);
 assert.ok(r.additionalMeasures.some(x=>!x.required&&x.source==='ДК 10'));
 r=calc([ak('6.2'),ak('6.11')]);assert.equal(r.additionalMeasures.filter(x=>x.required).length,2);
});
test('Outstanding debt combines AK and DK, not a cap/arrest and accounts for existing debt',()=>{
 let r=calc([ak('6.6'),dk('19'),dk('20'),dk('21')]);assert.equal(r.fineMax,90000);assert.ok(r.warnings.some(x=>x.includes('75000')||x.includes('75 000')));assert.equal(r.hasTerm,false);
 r=calc([dk('12')],{},{existingFineDebt:65000});assert.equal(r.fineMax,15000);assert.ok(r.warnings.some(x=>x.includes('75 000')));
 r=calc([dk('12')],{},{existingFineDebt:-1});assert.equal(r.complete,false);
});

