const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const admin = require('../renderer/admin-calc.js');
const parser = require('../lib/law-parser.js');
const root = path.resolve(__dirname,'..');

const rule=(punishment,num='4.1',extra={})=>({docType:'rules',label:'ПП',docId:'fixture',num,punishment,...extra});
const suggest=(text,cmd='ban',server='rmrp')=>admin.suggestRange([rule(text)],cmd,server);
const bounds=r=>r&&[r.min,r.max];
const build=(text,cmd='ban',term='7',extra={})=>admin.buildCommand({items:[rule(text)],cmd,term,
  serverId:'rmrp',staticId:'12345',...extra});
const has=(result,code)=>result.errorDetails.some(e=>e.code===code);
const docs=new Map();
function actual(server,docId,num,label='ПП') {
  const key=server+'#'+docId;
  if (!docs.has(key)) {
    const file=server==='nova-sa'?'data/bundle.json':server==='rmrp'?'data/rmrp/bundle.json':('data/'+server+'/bundle.json');
    const raw=JSON.parse(fs.readFileSync(path.join(root,file),'utf8')).docs.find(d=>String(d.id)===docId);
    assert.ok(raw,'bundled source document exists: '+key);
    docs.set(key,parser.parseDocument(raw.markdown,{...raw,server}).articles);
  }
  const a=docs.get(key).find(a=>a.num===num);
  assert.ok(a,'real article exists: '+key+' '+num);
  return {...a,id:key+'#'+num,docType:'rules',docId:key,label,num};
}

test('server commands are typed and no unknown fallback',()=>{
  assert.deepEqual(admin.commands('rmrp').map(x=>x.id),['demorgan','ban','mute','warn']);
  for(const id of ['nova-sa','nova-mirage','nova-newera'])
    assert.deepEqual(admin.commands(id).map(x=>x.id),['jail','ban','mute','warn']);
  assert.deepEqual(admin.commands('unknown'),[]);
});
test('fixed, hyphen, ordinal and word-to-word ranges',()=>{
  assert.deepEqual(bounds(suggest('Ban 7 дней')), [7,7]);
  assert.deepEqual(bounds(suggest('Ban 3–7 дней')), [3,7]);
  assert.deepEqual(bounds(suggest('Ban 2-х дней')), [2,2]);
  assert.deepEqual(bounds(suggest('Ban 1-го дня')), [1,1]);
  assert.deepEqual(bounds(suggest('Ban от 3 до 7 дней')), [3,7]);
  assert.deepEqual(bounds(suggest('Ban от 3 дней до 7 дней')), [3,7]);
});
test('compound hours and minutes, distinct endpoints with units',()=>{
  for(const text of ['JAIL на 1 час 30 минут','JAIL 1ч30мин','JAIL 1 час и 30 минут'])
    assert.deepEqual(bounds(suggest(text,'jail','nova-sa')),[90,90],text);
  assert.deepEqual(bounds(suggest('MUTE от 1 часа 30 минут до 2 часов','mute')),[90,120]);
  assert.deepEqual(bounds(suggest('DEmorGAN 2 часа','demorgan')),[120,120]);
});
test('open comparisons retain unknown endpoint and exact inclusivity',()=>{
  for(const text of ['BAN до 5 дней','BAN не более 5 дней','BAN <=5 дней','BAN ≤ 5 дней']) {
    const r=suggest(text);assert.deepEqual(bounds(r),[null,5],text);assert.equal(r.maxInclusive,true);
  }
  for(const text of ['BAN от 5 дней','BAN не менее 5 дней','BAN >=5 дней','BAN ≥ 5 дней']) {
    const r=suggest(text);assert.deepEqual(bounds(r),[5,null],text);assert.equal(r.minInclusive,true);
  }
  const upper=suggest('BAN менее 5 дней');assert.equal(upper.maxInclusive,false);
  const lower=suggest('BAN более 5 дней');assert.equal(lower.minInclusive,false);
  assert.equal(build('BAN менее 5 дней','ban','5').ok,false);
  assert.equal(build('BAN менее 5 дней','ban','4').ok,true);
});
test('ambiguous duration and unit never turns into fabricated numeric term',()=>{
  for(const text of ['Ban до смены пола','Ban навсегда','Permaban']) {
    const r=suggest(text);assert.deepEqual(bounds(r),[null,null]);assert.equal(r.indefinite,true);
    assert.equal(build(text).ok,false);
  }
  for(const text of ['Ban 5','Ban 60 минут','Ban 4-2 дня','Ban 1.5 дня']) {
    const r=suggest(text);assert.deepEqual(bounds(r),[null,null],text);assert.equal(r.complete,false,text);
    assert.equal(build(text).ok,false,text);
  }
});
test('explicit disjoint alternatives and permanent ban',()=>{
  const r=suggest('Ban 3-7 дней / Ban 31 день / Permaban');
  assert.deepEqual(bounds(r),[3,null]);assert.equal(r.indefinite,true);
  assert.equal(r.items[0].options[2].permanent,true);
  assert.equal(build('Ban 3-7 дней / Ban 31 день / Permaban','ban','7').ok,true);
  assert.equal(build('Ban 3-7 дней / Ban 31 день / Permaban','ban','31').ok,true);
  const bad=build('Ban 3-7 дней / Ban 31 день / Permaban','ban','20');
  assert.ok(has(bad,'out_of_range'));assert.equal(bad.command,'');
});
test('mixed sanctions do not steal durations',()=>{
  const text='MUTE 30 минут + Demorgan 120 минут / Ban 3 дня';
  assert.deepEqual(bounds(suggest(text,'mute')),[30,30]);
  assert.deepEqual(bounds(suggest(text,'demorgan')),[120,120]);
  assert.deepEqual(bounds(suggest(text,'ban')),[3,3]);
  assert.equal(suggest('Demorgan 120 минут','mute','nova-sa'),null);
  assert.equal(suggest('JAIL 60 минут','demorgan','rmrp'),null);
  assert.equal(suggest('WARN + Ban 7 дней','warn').noTerm,true);
});
test('MUTE slash carry is restricted to text/voice chat qualifier',()=>{
  assert.deepEqual(bounds(suggest('Mute текстового / голосового чата на 90-240 минут','mute')),[90,240]);
  assert.deepEqual(bounds(suggest('Mute чата на 30-60 минут / голосового чата на 30-120 минут / Demorgan 360 минут','mute')),[30,120]);
  assert.deepEqual(bounds(suggest('Блокировка текстового / голосового чата на 240 минут','mute')),[240,240]);
  assert.deepEqual(bounds(suggest('Mute 30 минут / 120 минут на исправление','mute')),[30,30]);
  assert.deepEqual(bounds(suggest('Mute 30 минут / Pacifist 120 минут','mute')),[30,30]);
});
test('full condition source retained and correctly assigned for long RMRP rule',()=>{
  const e=actual('rmrp','42266','5.10');
  const r=admin.suggestRange([e],'ban','rmrp');
  assert.deepEqual(bounds(r),[7,180]);
  assert.deepEqual(r.items[0].options.map(o=>o.min),[7,31,180]);
  assert.match(r.items[0].options[1].condition,/В случае если/i);
  assert.match(r.items[0].options[2].condition,/при повторном/i);
  assert.match(r.items[0].source,/конфискаци/i);
  assert.ok(r.warnings.some(x=>x.includes('условий')));
});
test('actual RMRP rules 3.1, 3.3, 4.7, 4.11 and 5.4.1',()=>{
  const checks=[['3.1','mute',[240,240]],['3.3','ban',[3,null]],
    ['4.7','mute',[30,120]],['4.11','mute',[90,240]],['5.4.1','ban',[14,31]],
    ['4.1.1','demorgan',[15,15]]];
  for(const [num,cmd,expected] of checks)
    assert.deepEqual(bounds(admin.suggestRange([actual('rmrp','42266',num)],cmd,'rmrp')),expected,num);
});
test('actual Nova interrogation rules across all three servers',()=>{
  for(const server of ['nova-sa','nova-mirage','nova-newera']) {
    const e=actual(server,'402996','1.2','ПД');
    assert.deepEqual(bounds(admin.suggestRange([e],'jail',server)),[60,60],server);
    const result=admin.buildCommand({items:[e],serverId:server,cmd:'jail',staticId:'123',term:'60',weapon:'1'});
    assert.equal(result.ok,true,server);assert.equal(result.command,'/jail 123 60 1 ПД 1.2');
  }
});
test('duplicate punishment and split pieces are not summed',()=>{
  const e=rule('BAN 3-7 дней / BAN 31 день','4.1',{punishments:['BAN 3-7 дней','BAN 31 день','BAN 3-7 дней']});
  const r=admin.suggestRange([e],'ban','rmrp');
  assert.deepEqual(bounds(r),[3,31]);assert.equal(r.items[0].options.length,2);
});
test('selected sanction option restricts range and command to chosen variant',()=>{
  const e=rule('BAN 3-7 дней / BAN 31 день','4.1',{id:'fixture#4.1'});
  const base=admin.suggestRange([e],'ban','rmrp');
  assert.equal(base.items[0].key,e.id);
  const selected={...e,adminOptionId:base.items[0].allOptions[1].id};
  const r=admin.suggestRange([selected],'ban','rmrp');
  assert.deepEqual(bounds(r),[31,31]);assert.equal(r.items[0].allOptions.length,2);
  const b=n=>admin.buildCommand({items:[selected],serverId:'rmrp',cmd:'ban',staticId:'1',term:String(n)});
  assert.equal(b(31).ok,true);assert.equal(b(7).ok,false);
});
test('partial match cannot produce command even if one item has duration',()=>{
  const entries=[rule('Ban 7 дней','1.1'),rule('Mute 30 минут','1.2')];
  const r=admin.suggestRange(entries,'ban','rmrp');
  assert.equal(r.complete,false);assert.equal(r.matchedAll,false);assert.deepEqual(bounds(r),[null,null]);
  const out=admin.buildCommand({items:entries,serverId:'rmrp',cmd:'ban',staticId:'1',term:'7'});
  assert.ok(has(out,'unmatched_sanction'));assert.equal(out.command,'');
});
test('multi-rule estimate only, distinct alternatives enforced',()=>{
  const entries=[rule('Ban 3 дня / Ban 31 день','4.1'),rule('Ban 2 дня / Ban 5 дней','4.2')];
  const r=admin.suggestRange(entries,'ban','rmrp');
  assert.deepEqual(bounds(r),[5,36]);assert.equal(r.estimated,true);
  assert.ok(r.warnings.some(x=>x.includes('ориентир')));
  const b=n=>admin.buildCommand({items:entries,serverId:'rmrp',cmd:'ban',staticId:'1',term:String(n)});
  assert.equal(b(33).ok,true);assert.equal(b(36).ok,true);assert.equal(b(20).ok,false);
  assert.ok(b(33).warnings.some(x=>x.includes('арифметической')));
});
test('real multiple RMRP demorgan rules keep estimate and scoped reason',()=>{
  const entries=['4.1.1','4.1.2'].map(n=>actual('rmrp','42266',n));
  const r=admin.suggestRange(entries,'demorgan','rmrp');
  assert.deepEqual(bounds(r),[60,60]);assert.equal(r.estimated,true);
  const b=admin.buildCommand({items:entries,serverId:'rmrp',cmd:'demorgan',staticId:'12345',term:'60'});
  assert.equal(b.ok,true);assert.equal(b.command,'/demorgan 12345 60 ПП 4.1.1 + ПП 4.1.2');
});
test('static must be positive digit sequence, term safe positive integer',()=>{
  for(const staticId of ['','0','000','-1','1.5','1e3','1 2','123/ban','___']) {
    const r=build('Ban 7 дней','ban','7',{staticId});assert.ok(has(r,'invalid_static'),staticId);assert.equal(r.command,'');
  }
  for(const term of ['','0','-7','7.0','7e0','abc','9007199254740992']) {
    const r=build('Ban 7 дней','ban',term);assert.ok(has(r,'invalid_term'),term);assert.equal(r.command,'');
  }
  assert.equal(build('Ban 7 дней','ban','7',{staticId:'000123'}).ok,true);
});
test('unsupported command and no placeholders in reason',()=>{
  assert.ok(has(build('JAIL 60 минут','jail','60'),'unsupported_command'));
  assert.ok(has(build('Ban 7 дней','ban','7',{items:[]}),'no_rules'));
  assert.ok(has(build('Ban 7 дней','ban','7',{items:[rule('Ban 7 дней','___')]}),'invalid_reason'));
  assert.ok(has(build('Ban 7 дней','ban','7',{items:[rule('Ban 7 дней','4.1',{label:'ПП /ban'})]}),'invalid_reason'));
});
test('no-term WARN and valid optional postfixes',()=>{
  const good=build('WARN','warn','',{byOn:true,nick:'Alex_Test',rtOn:true,rtTime:'09:05'});
  assert.equal(good.ok,true);assert.equal(good.command,'/warn 12345 ПП 4.1 / by Alex_Test (r-t 09:05)');
  assert.ok(has(build('WARN','warn','',{byOn:true,nick:'___'}),'invalid_nick'));
  assert.ok(has(build('WARN','warn','',{rtOn:true,rtTime:'24:60'}),'invalid_rt_time'));
  assert.equal(suggest('Устное предупреждение','warn'),null);
  assert.ok(has(build('JAIL 60 минут','jail','60',{serverId:'nova-sa',weapon:'2'}),'invalid_weapon'));
});
test('same number in different stable items is not silently deduped',()=>{
  const a=rule('Ban 7 дней','1.1',{id:'doc#chapter1-1.1'});
  const b=rule('Ban 7 дней','1.1',{id:'doc#chapter2-1.1'});
  const params={items:[a,b],serverId:'rmrp',cmd:'ban',staticId:'1',term:'14'};
  let r=admin.buildCommand(params);assert.ok(has(r,'ambiguous_reason'));assert.equal(r.range.items.length,2);
  r=admin.buildCommand({...params,items:[{...a,chapter:'Глава I'},{...b,chapter:'Глава II'}]});
  assert.equal(r.ok,true);assert.equal(r.command,'/ban 1 14 ПП 1.1 (Глава I) + ПП 1.1 (Глава II)');
  r=admin.buildCommand({...params,items:[a,a],term:'7'});
  assert.equal(r.ok,true);assert.equal(r.range.items.length,1);
});

test('explicit numeric alternatives without repeated command retain gaps',()=>{
  for(const t of ['Ban 3 дня или 7 дней','Ban 3 или 7 дней','Ban 3 дня либо 7 дней']){
    const r=suggest(t); assert.deepEqual(bounds(r),[3,7],t);
    assert.deepEqual(r.items[0].options.map(o=>o.min),[3,7],t);
    assert.equal(build(t,'ban','5').ok,false,t);
    assert.equal(build(t,'ban','7').ok,true,t);
  }
});

test('stale selected option invalidates safely and keeps alternatives selectable',()=>{
  const old=rule('Ban 3 дня / Ban 7 дней','4.1',{id:'doc#old'});
  const id=admin.suggestRange([old],'ban','rmrp').items[0].options[1].id;
  const revised={...old,punishment:'Ban 3 дня / Ban 31 день',adminOptionId:id};
  const range=admin.suggestRange([revised],'ban','rmrp');
  assert.equal(range.matchedAll,false);assert.equal(range.items[0].allOptions.length,2);
  const out=admin.buildCommand({items:[revised],serverId:'rmrp',cmd:'ban',staticId:'1',term:'31'});
  assert.ok(has(out,'unmatched_sanction'));assert.equal(out.command,'');
});
