'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const law = require('../lib/law-parser');
const root = path.resolve(__dirname, '..');
const profiles = {
  'nova-sa': ['data/bundle.json',76,2899],
  'nova-mirage': ['data/nova-mirage/bundle.json',67,2853],
  'nova-newera': ['data/nova-newera/bundle.json',72,2416],
  rmrp: ['data/rmrp/bundle.json',58,2173],
};
const bundles = Object.fromEntries(Object.entries(profiles).map(([server,[file]])=>[server,JSON.parse(fs.readFileSync(path.join(root,file),'utf8'))]));
function document(server,id) {
  const doc=bundles[server].docs.find(d=>String(d.id)===String(id));
  assert.ok(doc, `Missing fixture ${server}/${id}`);
  return law.parseDocument(doc.markdown,{...doc,server});
}
function article(server,id,num) {
  const a=document(server,id).articles.find(x=>x.num===String(num));
  assert.ok(a,`Missing article ${server}/${id}/${num}`);
  return a;
}
function range(v, min, max) { assert.ok(v); assert.equal(v.min,min); assert.equal(v.max,max); }

for(const [server,[file,count,articleCount]] of Object.entries(profiles)){
  test(`parse every ${server} bundled document and produce unique stable identities`,()=>{
    const bundle=bundles[server];
    if (bundle.generatedAt==='2026-12-29T16:37:18+03:00') assert.equal(bundle.docs.length,count);
    let total=0;
    for(const doc of bundle.docs){
      const parsed=law.parseDocument(doc.markdown,{...doc,server});
      total+=parsed.articles.length;
      assert.equal(new Set(parsed.articles.map(a=>a.id)).size,parsed.articles.length,`${doc.id} duplicate article identity`);
      for(const a of parsed.articles){
        assert.ok(a.id && a.num && a.source);
        assert.ok(!/\.$/.test(a.num));
        if(a.requiresPart){ assert.equal(a.term,null);assert.equal(a.sentence,null);assert.equal(a.stars,0);assert.equal(a.fine,'');}
        if(a.status==='repealed'||a.status==='general'){assert.equal(a.punitive,false);assert.equal(a.term,null);assert.equal(a.sentence,null);}
        assert.equal(new Set((a.parts||[]).map(p=>p.id)).size,(a.parts||[]).length);
      }
    }
    if(bundle.generatedAt==='2026-12-29T16:37:18+03:00') assert.equal(total,articleCount);
  });
}

test('New Era УК all 116 explicit headings plus two real plain-numbered provisions',()=>{
  const doc=bundles['nova-newera'].docs.find(d=>d.id==='412046');
  const parsed=document('nova-newera','412046');
  const headers=[...doc.markdown.matchAll(/^\s*\*{0,4}Статья\*{0,4}\s+(\d+(?:\.\d+)*)/gmi)].map(m=>m[1]);
  assert.equal(headers.length,116);
  assert.equal(parsed.articles.length,118);
  for(const n of headers) assert.ok(parsed.articles.some(a=>a.num===n),n);
  for(const n of ['4.2.6','4.2.6.1']) assert.equal(parsed.articles.find(a=>a.num===n)?.status,'general');
});
test('New Era УК uses article 1.4 severity, not Horizon prohibition table',()=>{
  const x=article('nova-newera','412046','6.1'), y=article('nova-newera','412046','6.2');
  range(x.sentence,48,48); assert.equal(x.stars,4);assert.equal(x.starRule,null);
  range(y.sentence,60,60); assert.equal(y.stars,5);assert.equal(y.starRule,null);
});
test('New Era УК 9.4 preserves different subjects and no default part',()=>{
  const a=article('nova-newera','412046','9.4');assert.equal(a.requiresPart,true);assert.equal(a.sentence,null);
  assert.equal(a.parts.length,2);range(a.parts[0].sentence,36,36);range(a.parts[1].sentence,48,48);
  assert.equal(a.parts[0].stars,3);assert.equal(a.parts[1].stars,4);
});
test('New Era АК comment 2 converts statutory custody days; alternative raw sanction and upper fine bound remain',()=>{
  const a=article('nova-newera','412045','17');range(a.term,20,20);
  const b=article('nova-newera','412045','11');range(b.term,10,10);
  assert.equal(b.fineRange.min,null);assert.equal(b.fineRange.max,40000);
  assert.equal(b.fineRange.qualifier,'up-to');assert.match(b.punishment,/либо/);
});
test('New Era ДК common sanction applies individually to articles 6, 6.1, 6.2',()=>{
  for(const n of ['6','6.1','6.2']){
    const a=article('nova-newera','412044',n);assert.ok(a.punitive);range(a.fineRange,20000,20000);
  }
});
test('Horizon УК 10.11 repeated duration unit is a range not sum',()=>{
  const a=article('nova-sa','411152','10.11');range(a.sentence,4,7);range(a.term,12,21);
  const x=article('nova-sa','411152','16.5');range(x.sentence,22,22);range(x.term,60,60);
});
test('Horizon repealed and general provisions unselectable',()=>{
  const a=article('nova-sa','411152','11.3');assert.equal(a.status,'repealed');
  for(const n of ['4.11','4.15']) assert.equal(article('nova-sa','411152',n).status,'general');
});
test('Mirage АК exact sanction separate from commentary and compensation',()=>{
  for(const [n,lo,hi] of [['6.1',17500,35000],['10.1',20000,40000],['7.5',10000,20000],['7.7',10000,20000]])
    range(article('nova-mirage','414310',n).fineRange,lo,hi);
});
test('Mirage УК 17.7 multiline nested part header and explicit наказание. retained',()=>{
  const a=article('nova-mirage','414308','17.7');assert.equal(a.requiresPart,true);
  assert.equal(a.parts.length,2); range(a.parts[0].sentence,12,24);range(a.parts[1].sentence,24,36);
  assert.equal(a.parts[0].tag,'Региональная');
});
test('Mirage ДК dangling-dot article normalized',()=>assert.equal(article('nova-mirage','414969','3.13').num,'3.13'));
test('RMRP judicial code 77 articles, not headings from quoted TOC',()=>assert.equal(document('rmrp','36288').articles.length,77));
test('RMRP УПК nested markdown heading and bold part numbers restored',()=>{
  for(const n of ['22-3','22-4','22-5','22-6','22-7','22-8','22-9']) assert.ok(article('rmrp','90218',n).parts.length>0,n);
  assert.equal(article('rmrp','90218','22-2').status,'repealed');
});
test('RMRP substantive later posts remain, including all three appendices and PДД chapter XVI',()=>{
  for(const n of ['16.1','16.2']) assert.ok(article('rmrp','58190',n).source.length>30);
  for(const n of [1,2,3]) assert.ok(article('rmrp','25063','Приложение '+n).source.length>50);
});
test('RMRP ruble fines keep lower/upper bounds from spelled amounts and alternate arrest',()=>{
  range(article('rmrp','58229','5.1').fineRange,20000,50000);
  range(article('rmrp','58229','5.2').fineRange,10000,20000);
  const a=article('rmrp','58229','8.1');range(a.fineRange,10000,30000);range(a.term,7,7);assert.match(a.punishment,/либо/);
});
test('Nova 406242 punctuation and whole-bold-title rules are recognized',()=>{
  const x=article('nova-sa','406242','2.1');assert.match(x.punishment,/BAN навсегда/);
  const y=article('nova-sa','406242','4.8');assert.match(y.punishment,/60 до 120 минут/);
});
test('RMRP OOC Mute channels and long multi-ban clause preserved',()=>{
  assert.match(article('rmrp','42266','4.7').punishment,/30-120 минут/);
  assert.match(article('rmrp','42266','4.11').punishment,/90-240 минут/);
  const a=article('rmrp','42266','5.10');assert.match(a.punishment,/Ban 7 дней/);assert.match(a.punishment,/Ban 31 день/);assert.match(a.punishment,/Ban 180 дней/);
});
test('Synthetic article identity stable on wording change, unique across repeated numbers in distinct chapters',()=>{
  const first='**Глава I. Первая**\n****Статья** 1.** Первый текст\n**Наказание:** штраф 500$\n**Глава II. Вторая**\n**Статья 1.** Второй текст\n**Наказание:** штраф 600$';
  const opts={server:'nova-sa',title:'Административный кодекс',kind:'laws'};
  const before=law.parseDocument(first,opts).articles;
  const after=law.parseDocument(first.replace('Первый текст','Новый текст'),opts).articles;
  assert.equal(before.length,2);assert.notEqual(before[0].id,before[1].id);assert.equal(before[0].id,after[0].id);
});
test('Synthetic explicit sanction before reference to other punishment and Unicode normalization',()=>{
  const src='****Статья** 3.13.** Заголовок\u200b\nНарушение влечет ответственность по статье 2.\n**Санкция.** Штраф от 1000 до 2000 рублей.';
  const a=law.parseDocument(src,{server:'rmrp',title:'Кодекс об административных правонарушениях'}).articles[0];
  assert.equal(a.num,'3.13');range(a.fineRange,1000,2000);assert.match(a.punishment,/Штраф/);
});
test('Synthetic range syntax in real duration units',()=>range(law.termToMinutes('((от 20 до 45 мин))',{server:'nova-mirage'}),20,45));


test('Mirage jurisdiction metadata retained on article and selected part',()=>{
  for(const [n,tag] of [['7.1','Федеральная'],['19','Региональная'],['11.3','Финансовая']])
    assert.equal(article('nova-mirage','414308',n).tag,tag);
  const x=article('nova-mirage','414308','17.7');
  assert.equal(x.parts[0].tag,'Региональная');
  assert.equal(x.parts[1].tag,'Региональная / Федеральная');
});
