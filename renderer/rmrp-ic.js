/* RMRP only: sanction applicability and authority are distinct. Sources are
 * the bundled 2026-12-29 law snapshot; this module never executes punishment. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RPRmrpIC=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const ref=(docId,article)=>({serverId:'rmrp',docId,article,url:'https://forum.rmrp.ru/threads/'+docId+'/'});
  const PK=article=>ref('58424',article), UK=article=>ref('58209',article), AK=article=>ref('58229',article);
  const between=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
  const list=(...v)=>new Set(v.map(String));
  const normalize=n=>String(n||'').replace(/\.+$/,'').replace(/^64-1$/,'64.1');
  const rootNum=n=>parseInt(normalize(n),10);
  const COURT_ONLY=list(50,51,52,69,71,72,81,82,83,84,85,88);
  const FSB_TRANSFER=list(53,55,72,73,74,75,78);
  const protectedTransfer=list(37,55,78);
  const ordinaryAuthority=num=>{
    const value=normalize(num),n=rootNum(value);
    // Interstitial numbered articles within an explicit span are covered.
    // A standalone reference (e.g. 86) does not silently include 86-2.
    if(value!==String(n))return between(n,37,48)||between(n,56,67)||between(n,90,97);
    return between(n,37,49)||n===54||between(n,56,68)||n===70||n===86||n===87||n===89||between(n,90,98);
  };
  const protectedOnDuty=(num,part)=>{
    let n=rootNum(num), pt=normalize(part), normalized=normalize(num);
    if(n===68)return pt==='68.4'||pt==='68.5';
    return between(n,37,42)||[46,47,49].includes(n)||between(n,53,64)||normalized==='64.1'||n===67||
      between(n,69,80)||n===87||['88-1','88-2'].includes(normalized)||between(n,89,90)||between(n,92,93)||between(n,95,99);
  };
  // PK 12.5 uses specific parts, not the whole article for 49/62/63/68/76/90/92.
  const dismissal=(num,part)=>{
    const n=rootNum(num), pt=normalize(part), normalized=normalize(num);
    if([49,62,63,68,76,90,92].includes(n))
      return list('49.2','62.3','63.4','68.5','76.3','90.2','90.3','92.2').has(pt);
    return between(n,37,42)||n===46||n===47||between(n,53,60)||n===64||normalized==='64.1'||n===67||
      between(n,69,75)||n===77||n===79||n===87||['88-1','88-2'].includes(normalized)||n===89||n===99;
  };
  const codd=n=>{const v=String(n||'').match(/^9\.(\d+)/),x=v?Number(v[1]):0;return [9,14,15,45].includes(x)||between(x,18,25)||between(x,30,36);};
  const PROCS=[
    {id:'calculationOnly',label:'Только расчёт санкции'},
    {id:'officer',label:'Иной сотрудник правоохранительного органа'},
    {id:'trafficPolice',label:'УГИБДД'},
    {id:'codd',label:'ЦОДД'},
    {id:'federalSecurity',label:'ФСБ'},
    {id:'sk',label:'Следственный комитет'},
    {id:'prosecutor',label:'Прокуратура'},
    {id:'court',label:'Суд'},
  ];
  const SUBJECTS=[
    {id:'ordinary',label:'Обычное физическое лицо'},
    {id:'governmentEmployee',label:'Государственный служащий'},
    {id:'publicEmployee',label:'Работник госоргана (статус госслужащего не установлен)'},
    {id:'advocate',label:'Адвокат'},
    {id:'protectedGovHead',label:'Руководитель госоргана / защищённое должностное лицо (ПК 12.10)'},
    {id:'protectedAdvocateHead',label:'Руководитель адвокатской палаты (ПК 12.10)'},
    {id:'judge',label:'Судья'},
    {id:'candidate',label:'Кандидат на должность губернатора в период неприкосновенности'},
    {id:'organization',label:'Организация'},
  ];
  const yesNo=[{id:'no',label:'Нет / не установлено'},{id:'yes',label:'Да, установлено'}];
  const protectedSubjects=list('governmentEmployee','publicEmployee','advocate','protectedGovHead','protectedAdvocateHead');
  const government=list('governmentEmployee');
  const uncertainGovernment=list('publicEmployee','protectedGovHead','judge');
  const rank={notChecked:0,authorized:1,pending:2,transferRequired:3,denied:4};
  const exemptions={
    'УК#48':{label:'Установлено повреждение по неосторожности (а не умышленное)?',source:UK('48 примечание 3'),text:'По неосторожности УК 48 не применяется; требуется иная квалификация.'},
    'УК#64':{label:'Хранение/использование разрешено примечанием УК 64 (включая служебные условия и устав)?',source:UK('64 примечание 2'),text:'Разрешённое примечанием хранение не квалифицируется как незаконное; проверьте фактические условия.'},
    'УК#79':{label:'Для дающего взятку установлены условия освобождения из примечания (активное содействие и вымогательство либо добровольное сообщение)?',source:UK('79 примечание'),text:'Примечание УК 79 освобождает дающего взятку при соблюдении указанных условий.'},
    'УК#86-2':{label:'Отказ касается показаний против себя, супруга или близких родственников?',source:UK('86-2 примечание'),text:'Отказ от таких показаний не влечёт ответственности по УК 86-2.'},
    'АК#8.9':{label:'Требование касается документов/материалов, значимых для проверки сообщения о преступлении или предварительного расследования?',source:AK('8.9 примечание'),text:'По примечанию КоАП 8.9 ответственность определяется УК; требуется отдельная квалификация.'},
    'АК#8.12':{label:'Подтверждено исключение: медицинская маска из специализированного магазина или декоративная маска на санкционированном Правительством мероприятии?',source:AK('8.12'),text:'Указанное исключение КоАП 8.12 не образует данный состав.'},
    'АК#9.4':{label:'ТС куплено у другого физлица, и не истёк срок до конца календарного дня, следующего за покупкой?',source:AK('9.4 примечание'),text:'До окончания установленного льготного срока ответственность по КоАП 9.4 не применяется.'},
    'АК#9.31':{label:'Остановка подпадает под указанное в 9.31 исключение (посадка/высадка или вынужденная остановка)?',source:AK('9.31'),text:'Исключение из состава КоАП 9.31 установлено.'},
  };
  function create({options={},items=[],out,ask,numberAsk,info,warn,error}){
    out.additionalMeasures ||= [];
    out.authorityErrors ||= [];
    out.authorityStatus='notChecked';
    out.authorized=null;
    out.separateFines ||= [];
    out.excludedKeys ||= [];
    const actual=items.filter(x=>x&&x.docType!=='rules'&&['УК','АК','КОАП','КоАП'].includes(x.code));
    const hasCases=actual.length>0;
    const suppliedProcedure=options.rmrpProcedure||options.actor||'calculationOnly';
    const procedure=PROCS.some(c=>c.id===suppliedProcedure)?suppliedProcedure:'invalid';
    let subject=options.rmrpSubject||'ordinary';
    const explicitSubject=!!options.rmrpSubject;
    const validSubject=SUBJECTS.some(c=>c.id===subject);
    let authoritySeen=false;
    const measure=(key,label,text,source,required=true)=>{
      if(!out.additionalMeasures.some(m=>m.key===key&&m.text===text))
        out.additionalMeasures.push({key,label,text,required,source});
    };
    function mark(status,text){
      if(rank[status]>rank[out.authorityStatus])out.authorityStatus=status;
      if(status==='authorized')authoritySeen=true;
      if(text){
        if(status==='denied'||status==='pending'||status==='transferRequired') {
          if(!out.authorityErrors.includes(text))out.authorityErrors.push(text);
          warn(text);
        } else info(text);
      }
    }
    if(hasCases){
      ask('@global','rmrpProcedure','RMRP: кто назначает наказание / режим расчёта',PROCS,procedure,false);
      // Salary special case requires subject; otherwise calculation may use ordinary
      // assumptions, with an explicit unverified-authority state.
      const needSubject=actual.some(x=>['АК','КОАП','КоАП'].includes(x.code)&&['8.9','8.10'].includes(String(x.num)));
      ask('@global','rmrpSubject','RMRP: статус лица, к которому применяется санкция',SUBJECTS,
        explicitSubject?subject:(needSubject?'':subject),needSubject);
      if(procedure==='invalid')mark('denied','RMRP: указанная роль не предусмотрена.');
      if(!validSubject){error('RMRP: неизвестный статус лица.');subject='ordinary';}
      if(procedure==='calculationOnly')warn('RMRP: показан расчёт по санкциям, право конкретного сотрудника назначить наказание не проверено.');
      else if(!explicitSubject)mark('pending','RMRP: подтвердите статус лица для проверки полномочий.');
    }
    function option(key,field,label,choices,value,required=false){
      ask(key,field,label,choices,value,required);
      if(value!=null&&value!==''&&!choices.some(c=>c.id===value)){
        error(label+': недопустимое значение.');
        return '';
      }
      return value||'';
    }
    function yes(key,field,label,value,required=true){
      return option(key,field,label,yesNo,value,required);
    }
    function governmentChoice(){
      if(government.has(subject))return 'yes';
      if(uncertainGovernment.has(subject))return yes('@global','rmrpGovtStatus','Подтверждён именно статус государственного служащего для специального штрафа?',options.rmrpGovtStatus,true);
      return 'no';
    }
    function prep({item,chosen,key,label,code,choice,fine,sentence,term,prison,administrative,mode,fixedChoice,raw}){
      const n=normalize(item.num), isProtected=protectedSubjects.has(subject);
      const part=String(chosen.label||'');
      let payer='person';
      if(code==='АК'&&n==='6.2')payer='medicalOrganization';
      if(code==='АК'&&n==='6.5')payer='governmentOrganization';
      if(code==='АК'&&n==='6.2'||code==='АК'&&n==='6.5') {
        const name=payer==='medicalOrganization'?'медицинская организация':'государственная организация';
        measure(key,label,'Плательщик штрафа — '+name+', а не физическое лицо.',AK(n));
      }
      if(code==='АК'&&n==='8.16')measure(key,label,'Штраф налагается на должностное лицо.',AK(n));
      const ex=exemptions[code+'#'+n];
      if(ex){
        const v=yes(key,'rmrpExemption',label+': '+ex.label,choice.rmrpExemption,true);
        if(!v)return {skip:true};
        if(v==='yes'){
          info(label+': '+ex.text);
          out.excludedKeys.push(key);
          measure(key,label,ex.text,ex.source);
          return {skip:true,exempt:true};
        }
      }
      if(code==='АК'&&['8.9','8.10'].includes(n)){
        if(!explicitSubject)return {skip:true};
        const govt=governmentChoice();
        if(!govt)return {skip:true};
        if(govt==='yes'){
          const s=choice.rmrpSalary;
          numberAsk(key,'rmrpSalary',label+': размер одного оклада (₽)',1,Math.floor(Number.MAX_SAFE_INTEGER/10),s,true);
          const v=Number(s);
          if(!Number.isSafeInteger(v)||v<=0||!Number.isSafeInteger(v*10)){
            if(s!=null&&s!=='')error(label+': требуется положительный целый размер оклада.');
            measure(key,label,'Штраф госслужащему: десять окладов; без размера оклада сумма не рассчитана.',AK(n));
            return {skip:true};
          }
          fine={min:v*10,max:v*10,qualifier:'fixed'};
          measure(key,label,'Специальный штраф госслужащему: 10 окладов.',AK(n));
        }
      }
      if(code==='УК'&&isProtected&&fine&&prison&&/(?:^|\s)(?:или|либо)(?:\s|$)/i.test(raw)){
        const eligible=dismissal(n,part);
        const refusal=yes(key,'rmrpFineRefused',label+': подтверждён отказ от уплаты приоритетного штрафа (ПК 12.7)?',choice.rmrpFineRefused||'no',false);
        if(refusal==='yes'&&!eligible){
          warn(label+': ПК 12.7 прямо разрешает переход к другой мере при отказе для перечня ПК 12.5; по этой статье переход без отдельного решения не подтверждён.');
          out.unresolved.push(key+':rmrpFineRefusedLegalBasis');
          return {skip:true};
        }
        const selected=refusal==='yes'?'custody':'fine';
        if(mode&&mode!==selected)warn(label+': выбранная мера заменена предусмотренной ПК 12.7 ('+(selected==='fine'?'приоритет штрафа':'отказ от штрафа')+').');
        mode=selected;fixedChoice=true;
        info(label+': применяется специальный порядок выбора меры ПК 12.7.');
      }
      if(code==='АК'&&fine&&prison&&administrative&&choice.mode!=='custody'){
        const refusal=yes(key,'rmrpFineRefused',label+': лицо отказалось уплатить административный штраф (КоАП 4.6.1)?',choice.rmrpFineRefused||'no',false);
        if(refusal==='yes'){mode='custody';fixedChoice=true;info(label+': при отказе от уплаты штрафа применяется предусмотренный арест.');}
      }
      return {skip:false,fine,sentence,term,prison,administrative,mode,fixedChoice,payer};
    }
    function adjustAdmin({item,chosen,key,label,code,choice,fine,term,scale,range,finite}){
      if(code!=='АК')return {fine,term};
      const chapter9=/глава\s+(?:IX|9)(?=\W|$)/i.test(String(chosen.chapter||item.chapter||''))||/^9\.\d+/.test(String(item.num));
      if(fine&&chapter9){
        let doubling=explicitSubject?governmentChoice():(choice.specialDoubling||'no');
        // Preserve older callers' item-level choice when subject is not set.
        if(!explicitSubject) doubling=yes(key,'specialDoubling',label+': госслужащий, глава IX КоАП 4.7',doubling,false);
        if(explicitSubject&&choice.specialDoubling&&choice.specialDoubling!==doubling)
          warn(label+': сохранённый частный выбор удвоения заменён общим статусом лица.');
        if(doubling==='yes')fine=scale(fine,2);
      }else if(choice.specialDoubling==='yes')error(label+': удвоение применяется только к штрафу госслужащего по главе IX КоАП RMRP.');
      const variable=(r)=>r&&(r.min==null||r.max==null||r.min!==r.max);
      let aggravating=choice.adminAggravating||options.adminAggravating||'no';
      // A fixed sentence/fine cannot change; no redundant question.
      if(variable(fine)||variable(term)){
        aggravating=yes(key,'adminAggravating',label+': отягчающее обстоятельство установлено и не является признаком самого состава (КоАП 4.3.2, 4.6.2)?',aggravating,false);
      }
      if(aggravating==='yes'){
        if(fine&&finite(fine.max))fine=range(fine.max,fine.max);
        else if(fine){warn(label+': верхний предел штрафа при отягчении не установлен.');out.unresolved.push(key+':aggravatingMaximum');}
        if(term&&finite(term.max))term=range(term.max,term.max);
        else if(term){warn(label+': верхний предел ареста при отягчении не установлен.');out.unresolved.push(key+':aggravatingMaximum');}
      }
      return {fine,term};
    }
    function reviewAuthority({item,chosen,key,label,code,mode,fine,sentence,term,choice}){
      const n=normalize(item.num),part=String(chosen.label||''),base=rootNum(n);
      const prison=mode==='custody'||mode==='both'&&(sentence||term);
      const chapter9=code==='АК'&&/^9\.\d+/.test(n);
      // Record obligatory and conditional consequences separately from money/time.
      if(code==='УК'&&procedure==='court'&&prison){
        const maxMonths=chosen.sentence&&Number(chosen.sentence.max);
        if(Number.isFinite(maxMonths)&&maxMonths>0){
          const days=maxMonths<=24?'до 6 дней':maxMonths<=60?'6–12 дней':maxMonths<=120?'12–18 дней':'18–24 дня';
          measure(key,label,'УК 23.2–4: только суд вправе назначить дополнительное лишение права занимать определённые должности/заниматься деятельностью при установленном основании; диапазон по категории — '+days+'. Автоматически не назначено.',UK('12, 23.2–4'),false);
        }
      }
      if(code==='УК'&&n==='63')
        measure(key,label,'При установленном нарушении ФЗ «Об оружии»: аннулирование лицензии; при аннулировании изъятие найденных оружия, боеприпасов и спецсредств.',ref('25068','12.3–12.4'));
      if(code==='УК'&&prison&&protectedSubjects.has(subject)){
        if(dismissal(n,part)){
          if(subject==='protectedGovHead'||subject==='protectedAdvocateHead')
            measure(key,label,'Увольнение / прекращение статуса по ПК 12.5 только в судебном порядке для защищённого руководителя (12.10–11).',PK('12.5, 12.10–11'));
          else measure(key,label,'При назначении лишения свободы по этому составу работник подлежит увольнению / адвокат — прекращению статуса; исполняет руководство по решению уполномоченного лица.',PK('12.5, 12.9'));
        }else measure(key,label,'По ПК 12.6 увольнение / прекращение статуса на основании данного состава не допускается.',PK('12.6'),false);
      }
      if(subject==='candidate'){
        const exempt=chapter9||(code==='УК'&&(between(base,37,42)||between(base,53,59)||between(base,69,73)||base===89));
        if(!exempt){
          const lifted=yes('@global','rmrpCandidateImmunityLifted','Снята ли неприкосновенность кандидата постановлением Генеральной прокуратуры по ИК 7-1.3?',options.rmrpCandidateImmunityLifted||'no',false);
          if(lifted!=='yes')mark('denied',label+': неприкосновенность зарегистрированного кандидата, ИК 7-1.2–3.');
          measure(key,label,'Для кандидата проверить неприкосновенность и процессуальные исключения; снятие по ИК 7-1.3 действует на время следствия.',ref('73525','7-1'),false);
        }else measure(key,label,'Исключение ИК 7-1.2 относится к ответственности; процессуальные ограничения неприкосновенности сохраняются, проверьте порядок.',ref('73525','7-1.2'),false);
      }
      if(subject==='judge'&&!chapter9){
        measure(key,label,'Судья неприкосновенен; уголовное дело — Председатель СК с согласием Президиума ВС, иная административная ответственность — специальный порядок.',ref('36288','18.3–6'));
        if(procedure!=='calculationOnly')mark('pending',label+': необходима отдельная проверка специальной процедуры судьи по ФКЗ 64 ст.18.');
      }
      if(procedure==='calculationOnly'||procedure==='invalid')return;
      // Court-only labels rule out an officer even before subject is known.
      if(code==='УК'&&COURT_ONLY.has(n)&&procedure!=='court'){
        mark('denied',label+': состав прямо определяется судом по УК; выбранное лицо не может вынести окончательное решение.');
        if(FSB_TRANSFER.has(n))measure(key,label,'При задержании требуется передача ФСБ (ПК 13.3–4), но окончательное наказание определяет суд.',PK('13.3–4'));
        return;
      }
      if(!explicitSubject)return;
      if(subject==='organization'&&code==='УК'){
        mark('pending',label+': для ответственности организации и физического лица требуется отдельная квалификация; не подтверждено полномочие назначить УК организации.');
        return;
      }
      if(code==='АК'){
        if(chapter9&&mode==='other'&&/лишени[а-яё]*\s+прав[а-яё]*\s+(?:на\s+)?управлен/i.test(chosen.punishment||'')&&procedure!=='trafficPolice'){
          mark('pending',label+': полномочия по аннулированию водительских удостоверений установлены ПДД 15.8.1 за ГИБДД; проверьте компетенцию выбранного лица.');
        }else if(chapter9&&fine){
          if(procedure==='trafficPolice')mark('authorized');
          else if(procedure==='codd'&&codd(n))mark('authorized');
          else mark('denied',label+': штраф по главе IX вправе выписать УГИБДД или ЦОДД в пределах перечня (ПДД 15.17, ФЗ 99 ст.2.1.3).');
        }else if(procedure==='codd')mark('denied',label+': вне подтверждённого перечня ЦОДД, ФЗ 99 ст.2.1.3.');
        else if(subject==='judge'&&!chapter9)mark('pending',label+': решение о привлечении судьи — Президиум ВС (ФКЗ 64 ст.18.6).');
        else mark('authorized');
        return;
      }
      // An expressly court-only sanction remains so regardless of procedural
      // hand-off; a law-enforcement role is not a court.
      if(procedure==='court'){mark('authorized');return;}
      if(procedure==='codd'){mark('denied',label+': полномочие ЦОДД назначать уголовное наказание не подтверждено.');return;}
      if(protectedSubjects.has(subject)){
        const duty=option('@global','rmrpDuty','ПК 12: при исполнении служебных обязанностей?',[
          {id:'onDuty',label:'При исполнении'},{id:'offDuty',label:'Не при исполнении'}],options.rmrpDuty,false);
        if(!duty){mark('pending',label+': для особого порядка ПК 12 требуется уточнить исполнение обязанностей.');return;}
        if(duty==='onDuty'&&!protectedOnDuty(n,part)){
          const exception=protectedTransfer.has(String(base))||yes(key,'rmrpProtectedEmergency',label+': установлены исключительные обстоятельства задержания ПК 12.3?',choice.rmrpProtectedEmergency||'no',false)==='yes';
          if(!exception){
            mark('denied',label+': состав вне перечня ПК 12.2 для задержания при исполнении; рапорт прокурору/СК либо обращение в суд (12.2.1).');
            measure(key,label,'Рапорт с доказательствами или обращение согласно подследственности (ПК 12.2.1).',PK('12.2.1'));return;
          }
        }
        if(procedure==='sk'){
          const approval=option('@global','rmrpProsecutorApproval','ПК 12.9: присутствие и утверждение прокурором решения СК',[
            {id:'notPresent',label:'Прокурор отсутствует'},{id:'approved',label:'Присутствует, решение утверждено'},
            {id:'refused',label:'В утверждении отказано'},{id:'pending',label:'Не подтверждено'}],options.rmrpProsecutorApproval,false);
          if(approval==='approved'||approval==='notPresent')mark('authorized');
          else if(approval==='refused'){
            mark('denied',label+': прокурор отказал в утверждении; задержание прекращается (ПК 12.12).');
            measure(key,label,'Прекратить задержание; СК принимает материалы к собственному производству (ПК 12.12).',PK('12.12'));
          }else mark('pending',label+': подтвердите порядок утверждения решения СК по ПК 12.9.');
        }else if(procedure==='prosecutor'){
          const vacant=yes('@global','rmrpSkAbsent','ПК 12.9: отсутствует представитель СК?',options.rmrpSkAbsent,false);
          if(vacant==='yes')mark('authorized');
          else if(vacant==='no')mark('denied',label+': при наличии СК решение выносит СК; прокурор утверждает (ПК 12.9).');
          else mark('pending',label+': необходимо подтвердить отсутствие СК для решения прокурора.');
        }else{
          mark('transferRequired',label+': окончательное решение по адвокату/работнику госоргана относится к СК, при его отсутствии — прокуратуре (ПК 12.9).');
          measure(key,label,'Передать процессуальное решение СК/прокуратуре; допустимость первоначального задержания отдельно по ПК 12.1–4.',PK('12.1–4, 12.9'));
          if(duty==='onDuty'&&(procedure==='officer'||procedure==='trafficPolice')){
            const exception=protectedTransfer.has(String(base))||choice.rmrpProtectedEmergency==='yes';
            if(exception){
              const availability=option('@global','rmrpProtectedTransfer','ПК 12.3: возможность передать задержанного СК, ФСБ или прокуратуре',[
                {id:'pending',label:'Не проверено / ожидаются'},{id:'available',label:'Передача возможна'},
                {id:'unavailable',label:'Уполномоченные отсутствуют, передача невозможна'}],options.rmrpProtectedTransfer||'pending',false);
              if(availability==='unavailable'){
                measure(key,label,'ПК 12.3 допускает продолжение процессуальных действий самостоятельно с передачей дела СК; окончательное решение отдельно проверить по ПК 12.9.',PK('12.3, 12.9'));
              }else measure(key,label,'По исключению ПК 12.3 первоначальное задержание допускается с дальнейшей передачей СК/ФСБ/прокуратуре.',PK('12.3'));
            }else{
              const authorized=yes('@global','rmrpProsecutorOrder','ПК 12.1–2: решение прокурора о первоначальном задержании имеется?',options.rmrpProsecutorOrder,false);
              if(authorized!=='yes')mark('pending',label+': для первоначального задержания обычным правоохранителем требуется решение прокурора (ПК 12.1–2).');
            }
          }
        }
        return;
      }
      if(FSB_TRANSFER.has(String(base))){
        measure(key,label,'ПК 13.3–4: передача задержанного ФСБ; 5 минут на ответ, ещё 5 на прибытие. При отсутствии ответа/прибытия допускается продолжение с передачей уголовного/личного дела ФСБ.',PK('13.3–4'));
        if(procedure==='federalSecurity'){mark('authorized');return;}
        const transfer=option('@global','rmrpTransfer','ПК 13.3–4: статус вызова ФСБ',[
          {id:'pending',label:'Ожидание / не подтверждено'},{id:'arrived',label:'ФСБ прибыла, передаём задержанного'},
          {id:'unavailable',label:'Ответ/прибытие отсутствуют после установленного ожидания'}],options.rmrpTransfer||'pending',false);
        if(transfer==='unavailable')mark('authorized',label+': продолжение допускается после ожидания с обязательной передачей дела ФСБ.');
        else mark('transferRequired',label+': до подтверждённой передачи / истечения ожидания окончательное решение не подтверждено (ПК 13.3–4).');
        return;
      }
      if(ordinaryAuthority(n)){mark('authorized');return;}
      // PK 13.2 also allows SK/FSB/prosecution to assess fines without
      // initiating detention for the specific PK 12.2 list. Do not extend it
      // to any crime or an ordinary officer.
      if(mode==='fine'&&['sk','federalSecurity','prosecutor'].includes(procedure)&&protectedOnDuty(n,part)){
        measure(key,label,'Штраф без инициации задержания возможен по перечню ПК 12.2 уполномоченными СК/ФСБ/прокуратурой; при отказе применяется установленная процедура задержания.',PK('13.2'),false);
        mark('authorized');return;
      }
      mark('pending',label+': в перечне внесудебного решения ПК 13.2–4 не подтверждено это полномочие; требуется отдельная правовая проверка.');
    }
    function qualitative({item,chosen,key,label,code,mode,raw,choice}){
      if(mode==='other'&&/лишени[а-яё]*\s+прав[а-яё]*\s+(?:на\s+)?управлен/i.test(raw)){
        measure(key,label,'Выбрано лишение права на управление транспортным средством; денежный штраф за этот пункт не начислен.',AK(item.num));
      }else if(mode==='other'||mode==='compensation')measure(key,label,'Выбрана неденежная/иная предусмотренная мера; проверьте точную формулировку санкции.',ref(code==='УК'?'58209':'58229',item.num),false);
      reviewAuthority({item,chosen,key,label,code,mode,choice});
    }
    function adminFine(admin,all,combine){
      const org=admin.filter(x=>x.fine&&x.payer&&x.payer!=='person');
      const other=all.filter(x=>x.fine&&!org.includes(x));
      if(org.length&&(other.length||org.length>1)){
        for(const x of org){
          out.separateFines.push({key:x.key,label:x.label,payer:x.payer,fine:x.fine});
          const fmt=v=>v==null?'?':v.toLocaleString('ru-RU');
          const f=x.fine;
          measure(x.key,x.label,'Отдельный штраф организации: '+fmt(f.min)+(f.max!==f.min?'–'+fmt(f.max):'')+' ₽. Не складывается со штрафом другого плательщика.',AK(x.num));
        }
        warn('RMRP: штраф организации и штраф физлица/другой организации показаны раздельно.');
        return combine(admin.filter(x=>!org.includes(x)).map(x=>x.fine),'sum');
      }
      if(org.length===1)out.finePayer=org[0].payer;
      return combine(admin.map(x=>x.fine),'sum');
    }
    function finish(){
      if(procedure==='calculationOnly'&&out.authorityStatus==='notChecked'){out.authorized=null;return;}
      if(authoritySeen&&out.authorityStatus==='authorized')out.authorized=true;
      else if(out.authorityStatus==='notChecked')out.authorized=null;
      else out.authorized=false;
    }
    return {prep,adjustAdmin,reviewAuthority,qualitative,adminFine,finish};
  }
  return Object.freeze({create});
});
