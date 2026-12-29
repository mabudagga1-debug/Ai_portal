(() => {
'use strict';
const STORAGE='masar-planner-v1', SLOT=30, MAX_DAYS=365, MAX_COURSES=60;
const $=id=>document.getElementById(id);
const civil = value => {
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value||'')); if(!m)return NaN;
 const [y,mo,d]=m.slice(1).map(Number), t=Date.UTC(y,mo-1,d);
 const dt=new Date(t);if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)return NaN;
 return Math.round(t/86400000);
};
const key = day=>new Date(day*86400000).toISOString().slice(0,10);
const localKey=(dt=new Date())=>[dt.getFullYear(),String(dt.getMonth()+1).padStart(2,'0'),String(dt.getDate()).padStart(2,'0')].join('-');
const todayKey=()=>localKey();
const normalDigits=v=>String(v||'').trim().replace(/[٠-٩]/g,x=>String(x.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,x=>String(x.charCodeAt(0)-0x6f0));
function composeDate(day,month,year){
 const d=normalDigits(day),m=normalDigits(month),y=normalDigits(year);
 if(!/^\d{1,2}$/.test(d)||!/^\d{1,2}$/.test(m)||!/^\d{4}$/.test(y))return '';
 const date=y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');return Number.isFinite(civil(date))?date:'';
}
const localTime=dt=>[String(dt.getHours()).padStart(2,'0'),String(dt.getMinutes()).padStart(2,'0')].join(':');
const validTime=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(t||''));
const diff=(a,b)=>civil(a)-civil(b);
const addDays=(date,n)=>key(civil(date)+n);
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const dateFmt=new Intl.DateTimeFormat('ar',{weekday:'long',month:'long',day:'numeric',year:'numeric'});
const dateLabel=v=>{const [y,m,d]=v.split('-').map(Number);return dateFmt.format(new Date(y,m-1,d,12))};
const minLabel=n=>n<60?n+' دقيقة':n%60===0?(n/60)+' ساعة':Math.floor(n/60)+' س و '+(n%60)+' د';
const priorityLabels=['','عادية','مهمة','عالية'], diffLabels=['','سهلة','متوسطة','صعبة'];
const id=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const isCourse=c=>c&&typeof c.id==='string'&&typeof c.name==='string'&&c.name.trim()&&Number.isFinite(civil(c.date))&&[1,2,3].includes(c.difficulty)&&[1,2,3].includes(c.priority)&&Number.isInteger(c.minutes)&&c.minutes>=30&&c.minutes<=6000&&c.minutes%SLOT===0;
const isSession=(s,ids)=>s&&typeof s.id==='string'&&ids.has(s.courseId)&&Number.isFinite(civil(s.date))&&Number.isInteger(s.minutes)&&s.minutes>0&&s.minutes<=720&&s.minutes%SLOT===0&&typeof s.complete==='boolean';
/** Compute a bounded, deterministic plan. Civil day arithmetic avoids local DST jumps.
 * Completed sessions remain as credit. Unfinished earlier sessions are rebuilt only on explicit replans/edits.
 * Deadline pressure (cumulative remaining slots vs future capacity) outranks distribution and priority.
 */
function createPlan(courses,dailyMinutes,startDate,previous=[]){
 const cap=Math.floor(dailyMinutes/SLOT), start=civil(startDate), ids=new Set(courses.map(c=>c.id));
 const complete=previous.filter(s=>s.complete&&ids.has(s.courseId));
 const credited=new Map(), used=new Map();
 for(const s of complete){credited.set(s.courseId,(credited.get(s.courseId)||0)+s.minutes/SLOT);used.set(s.completedOn||s.date,(used.get(s.completedOn||s.date)||0)+s.minutes/SLOT)}
 const work=courses.map(c=>({...c,end:civil(c.date),remaining:Math.max(0,c.minutes/SLOT-(credited.get(c.id)||0))})).filter(c=>c.end>start&&c.end-start<=MAX_DAYS&&c.remaining>0);
 const deadlineSort=(a,b)=>a.end-b.end||b.priority-a.priority||b.difficulty-a.difficulty||b.remaining-a.remaining||a.id.localeCompare(b.id);
 const newSessions=[], preservedIds=new Set(complete.map(s=>s.id));
 const last=work.reduce((m,c)=>Math.max(m,c.end-1),start-1);
 // Single daily aggregate session per course; scheduled blocks never exceed the study capacity.
 for(let day=start;day<=last;day++){
  const when=key(day), capacity=Math.max(0,cap-(used.get(when)||0)); let free=capacity;
  const eligible=work.filter(c=>c.end>day&&c.remaining>0);
  const planned=new Map();
  // First calculate how many slots must be done today to meet each group of deadlines.
  for(const deadline of [...new Set(eligible.map(c=>c.end))].sort((a,b)=>a-b)){
   const group=eligible.filter(c=>c.end<=deadline&&c.remaining>0);
   const demand=group.reduce((a,c)=>a+c.remaining,0);
   let mandatory=Math.max(0,demand-cap*Math.max(0,deadline-day-1));
   while(mandatory>0&&free>0){
    const c=group.filter(c=>c.remaining>0).sort(deadlineSort)[0];if(!c)break;
    c.remaining--;free--;mandatory--;planned.set(c.id,(planned.get(c.id)||0)+1);
   }
  }
  // Pace each course over the available days. Higher priority and challenge get first preference
  // when multiple evenly paced courses compete for the daily capacity.
  const targets=new Map(eligible.map(c=>[c.id,Math.ceil((c.remaining+(planned.get(c.id)||0))/(c.end-day))]));
  while(free>0){
   const choices=eligible.filter(c=>c.remaining>0&&(planned.get(c.id)||0)<targets.get(c.id));
   choices.sort((a,b)=>(b.remaining/(b.end-day)*(1+(b.priority-1)*.13+(b.difficulty-1)*.10))-(a.remaining/(a.end-day)*(1+(a.priority-1)*.13+(a.difficulty-1)*.10))||deadlineSort(a,b));
   const c=choices[0];if(!c)break;
   c.remaining--;free--;planned.set(c.id,(planned.get(c.id)||0)+1);
  }
  for(const c of eligible.sort(deadlineSort)){
   const slots=planned.get(c.id)||0;if(slots){let sid='s:'+c.id+':'+when;while(preservedIds.has(sid))sid+=':r';newSessions.push({id:sid,courseId:c.id,date:when,minutes:slots*SLOT,complete:false,phase:'study'})}
  }
 }
 // Mark last planned block as recap. Leave completed phases intact.
 for(const c of courses){const session=newSessions.filter(s=>s.courseId===c.id).at(-1);if(session)session.phase='review'}
 const sessions=[...complete,...newSessions].sort((a,b)=>a.date.localeCompare(b.date)||a.courseId.localeCompare(b.courseId));
 return sessions;
}
/** Parse local .ics text only. No network requests. Accept DATE, floating DATE-TIME, UTC, TZID.
 * Unknown timezone/format or recurring series is reported to the student; recurring entries only import
 * the explicitly supplied first occurrence, never synthesize a timetable.
 */
function icsDate(value,tzid){
 const m=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value?.trim()||'');if(!m)return null;
 const day=m[1]+'-'+m[2]+'-'+m[3];if(!Number.isFinite(civil(day)))return null;
 if(!m[4])return {day,time:null,detail:'يوم كامل'};
 const hour=+m[4],minute=+m[5],second=+(m[6]||0);if(hour>23||minute>59||second>59)return null;
 const t=Date.UTC(+m[1],+m[2]-1,+m[3],hour,minute,second);
 if(m[7]){return {day:localKey(new Date(t)),time:localTime(new Date(t)),detail:'وقت UTC محوّل إلى توقيت جهازك'};}
 if(tzid){
  try{
   const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:tzid,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
   let instant=t;for(let i=0;i<4;i++){const parts=Object.fromEntries(fmt.formatToParts(new Date(instant)).map(p=>[p.type,p.value]));const actual=Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second);const adjustment=t-actual;if(!adjustment)break;instant+=adjustment}
   const parts=Object.fromEntries(fmt.formatToParts(new Date(instant)).map(p=>[p.type,p.value]));if(Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)!==t)return null;
   return {day:localKey(new Date(instant)),time:localTime(new Date(instant)),detail:'توقيت '+tzid+' محوّل إلى توقيت جهازك'};
  }catch{return null}
 }
 return {day,time:m[4]+':'+m[5],detail:'وقت محلي بحسب ملف التقويم'};
}
function unescapeText(s){return String(s||'').replace(/\\[nN]/g,' ').replace(/\\([,;\\])/g,'$1').trim().slice(0,100)}
const eventLabels={deadline:'موعد تسليم',open:'موعد فتح',close:'موعد إغلاق',other:'موعد من التقويم',exam:'موعد امتحان'};
const simplify=s=>String(s||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآ]/g,'ا').toLowerCase().trim();
function eventKind(title,type){
 const n=simplify(title);
 if(/\b(?:opens?|opening)\b|يفتح|موعد الفتح|موعد فتح|بداية الاتاحة/.test(n))return 'open';
 if(/\b(?:closes?|closing)\b|يغلق|اغلاق|موعد الغلق|نهاية الاتاحة/.test(n))return 'close';
 if(type==='VTODO'||/\b(?:due|deadline|submission)\b|مستحق|استحقاق|اخر موعد|تسليم/.test(n))return 'deadline';
 return 'other';
}
function baseEventTitle(t){return simplify(t).replace(/\b(?:is\s+)?(?:opens?|opening|closes?|closing|due|deadline)\b/g,' ').replace(/يفتح|يغلق|موعد الفتح|موعد فتح|اغلاق|موعد الغلق|مستحق|استحقاق/g,' ').replace(/[^\p{L}\p{N}]+/gu,' ').trim()}
function courseCode(category){const m=/\b([A-Z]{2,8})\s?(\d{4})(?:[-–]\d+)?\b/i.exec(category||'');return m?m[1].toUpperCase()+' '+m[2]:''}
const eventKey=e=>e.uid?e.uid+'|'+(e.recurrenceId||'')+'|'+e.kind:'';
const timeKey=e=>e.date+'T'+(e.time||'00:00');
function eventDescription(event){return dateLabel(event.date)+(validTime(event.time)?' · '+event.time+' (توقيت جهازك)':'')}
function calendarDetails(c){const values=[];if(c.calendarKind)values.push(eventLabels[c.calendarKind]||eventLabels.other);if(validTime(c.deadlineTime))values.push(c.deadlineTime+' (توقيت جهازك)');if(c.calendarCode)values.push(String(c.calendarCode).slice(0,50));else if(c.calendarCategory)values.push(String(c.calendarCategory).slice(0,100));return values}
function parseIcs(text){
 let current=null, type='', events=[], errors=0, repeats=0;
 const lines=String(text||'').replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n[ \t]/g,'').split('\n');
 const seen=new Set();
 for(const line of lines){
  if(/^BEGIN:(VEVENT|VTODO)$/i.test(line)){current={};type=line.slice(6).toUpperCase();continue}
  if(/^END:(VEVENT|VTODO)$/i.test(line)&&current){
   const e=current;current=null;
   if(e.STATUS?.value?.toUpperCase()==='CANCELLED')continue;
   const dt=type==='VTODO'?(e.DUE||e.DTSTART):e.DTSTART;
   const parsed=dt&&icsDate(dt.value,dt.params.TZID);
   const title=unescapeText(e.SUMMARY?.value);
   if(!title||!parsed){errors++;continue}
   const recurring=!!e.RRULE;if(recurring)repeats++;
   const uid=e.UID?.value?.slice(0,250)||'',category=unescapeText((e.CATEGORIES||e.CATEGORY)?.value),kind=eventKind(title,type),recurrenceId=e['RECURRENCE-ID']?.value?.slice(0,50)||'';
   const dedup=title+'|'+parsed.day+'|'+(parsed.time||'')+'|'+category+'|'+kind;if(seen.has(dedup))continue;seen.add(dedup);
   events.push({name:title,date:parsed.day,time:parsed.time,detail:parsed.detail+(recurring?' · حدث متكرر: التاريخ المذكور فقط':''),uid,recurrenceId,type,category,courseCode:courseCode(category),kind});
   if(events.length>=200){errors++;break}continue;
  }
  if(!current)continue;
  const colon=line.indexOf(':');if(colon<1)continue;
  const fields=line.slice(0,colon).split(';'),name=fields.shift().toUpperCase();
  if(!['DTSTART','DUE','SUMMARY','RRULE','UID','STATUS','CATEGORY','CATEGORIES','RECURRENCE-ID'].includes(name))continue;
  const params={};for(const prop of fields){const i=prop.indexOf('=');if(i>0)params[prop.slice(0,i).toUpperCase()]=prop.slice(i+1).replace(/^"|"$/g,'')}
  if(!current[name])current[name]={value:line.slice(colon+1),params};
 }
 for(const close of events.filter(e=>e.kind==='close')){
  const base=baseEventTitle(close.name);if(!base)continue;
  const candidates=events.filter(e=>e.kind==='open'&&baseEventTitle(e.name)===base&&simplify(e.category)===simplify(close.category)&&timeKey(e)<=timeKey(close)).sort((a,b)=>timeKey(b).localeCompare(timeKey(a)));
  if(candidates.length){const open=candidates[0];close.related={kind:'open',date:open.date,time:open.time};if(!open.related||timeKey(close)<timeKey(open.related))open.related={kind:'close',date:close.date,time:close.time};}
 }
 return {events:events.sort((a,b)=>timeKey(a).localeCompare(timeKey(b))||a.name.localeCompare(b.name,'ar')),errors,repeats};
}
function findCalendar(courses,event){
 const k=eventKey(event);
 if(k){const match=courses.find(c=>c.calendarKey===k);if(match)return match;}
 return courses.find(c=>c.name===event.name&&c.date===event.date&&(!c.deadlineTime||c.deadlineTime===event.time))||null;
}
function changedCalendar(existing,event){return !!(existing&&existing.calendarKey&&eventKey(event)===existing.calendarKey&&(existing.name!==event.name||existing.date!==event.date||(existing.deadlineTime||null)!==(event.time||null)||(existing.calendarCategory||'')!==(event.category||'')));}
function calendarMeta(event){return {calendarKey:eventKey(event),calendarKind:event.kind,deadlineTime:event.time||null,calendarCode:event.courseCode||'',calendarCategory:event.category||'',calendarRelated:event.related||null}}
const engine={civil,key,localKey,diff,addDays,createPlan,parseIcs,icsDate,eventKind,eventKey,courseCode,findCalendar,changedCalendar,calendarMeta,composeDate,normalDigits};
if(typeof module!=='undefined'&&module.exports)module.exports=engine;
if(typeof document==='undefined')return;

let state={courses:[],sessions:[],dailyMinutes:120,generatedOn:''};
let storageWarning=false;
try{
 const raw=localStorage.getItem(STORAGE);
 if(raw){const saved=JSON.parse(raw);if(saved&&typeof saved==='object'){
   state.courses=Array.isArray(saved.courses)?saved.courses.filter(isCourse).slice(0,MAX_COURSES):[];
   state.dailyMinutes=Number.isInteger(saved.dailyMinutes)&&saved.dailyMinutes>=30&&saved.dailyMinutes<=720&&saved.dailyMinutes%30===0?saved.dailyMinutes:120;
   const ids=new Set(state.courses.map(c=>c.id));state.sessions=Array.isArray(saved.sessions)?saved.sessions.filter(s=>isSession(s,ids)).slice(0,MAX_COURSES*MAX_DAYS):[];
   state.generatedOn=Number.isFinite(civil(saved.generatedOn))?saved.generatedOn:'';
 }}
}catch{storageWarning=true;}
let editing=null,filter='all',toastTimer,calendarSelections=[];
function toast(message){clearTimeout(toastTimer);const t=$('plannerToast');t.textContent=message;t.hidden=false;toastTimer=setTimeout(()=>{t.hidden=true},5200)}
function save(){try{localStorage.setItem(STORAGE,JSON.stringify(state));return true}catch{storageWarning=true;toast('تعذر حفظ البيانات في المتصفح؛ تبقى الخطة متاحة في الصفحة الحالية فقط.');return false}}
function generate(){state.sessions=createPlan(state.courses,state.dailyMinutes,todayKey(),state.sessions);state.generatedOn=todayKey();save();render()}
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function empty(title,subtitle){const div=el('div','empty-state');div.append(el('strong','',title),el('span','',subtitle));return div}
function button(text,fn,cls='planner-secondary'){const b=el('button',cls,text);b.type='button';b.addEventListener('click',fn);return b}
function validateDate(date){return Number.isFinite(civil(date))&&diff(date,todayKey())>=0&&diff(date,todayKey())<=MAX_DAYS}
const getCourse=id=>state.courses.find(c=>c.id===id);
const courseSessions=id=>state.sessions.filter(s=>s.courseId===id);
const passed=c=>diff(c.date,todayKey())<0;
function plannedCredit(c){return courseSessions(c.id).filter(s=>s.complete||diff(s.date,todayKey())>=0).reduce((sum,s)=>sum+s.minutes,0)}
function completed(c){return courseSessions(c.id).filter(s=>s.complete).reduce((sum,s)=>sum+s.minutes,0)}
function fieldFocus(field){const control=$(field);const trigger=control.nextElementSibling?.classList.contains('masar-select-trigger')?control.nextElementSibling:control;trigger.focus({preventScroll:false});return trigger}
function clearDateError(){const p=$('dateError');p.hidden=true;p.textContent='';for(const field of ['examDay','examMonth','examYear']){const control=$(field);control.removeAttribute('aria-invalid');if(control.nextElementSibling?.classList.contains('masar-select-trigger'))control.nextElementSibling.removeAttribute('aria-invalid')}}
function reportDateError(field,message){const p=$('dateError');p.textContent=message;p.hidden=false;$(field).setAttribute('aria-invalid','true');fieldFocus(field).setAttribute('aria-invalid','true');return ''}
function syncExamDate(show=false){
 clearDateError();
 const rawDay=normalDigits($('examDay').value),rawMonth=$('examMonth').value,rawYear=normalDigits($('examYear').value);
 const date=composeDate(rawDay,rawMonth,rawYear);$('examDate').value=date;
 if(!show)return date;
 if(!/^\d{1,2}$/.test(rawDay)||+rawDay<1||+rawDay>31)return reportDateError('examDay','أدخل يوماً صحيحاً من 1 إلى 31.');
 if(!rawMonth)return reportDateError('examMonth','اختر الشهر.');
 if(!/^\d{4}$/.test(rawYear))return reportDateError('examYear','أدخل سنة من أربعة أرقام.');
 if(!date)return reportDateError('examDay','هذا اليوم غير موجود في الشهر والسنة المحددين.');
 if(!validateDate(date))return reportDateError('examDay','اختر تاريخاً من اليوم وحتى سنة واحدة قادمة.');
 return date;
}
function setExamDate(date){
 const valid=Number.isFinite(civil(date)),parts=valid?date.split('-'):['','',''];
 $('examDay').value=valid?String(Number(parts[2])):'';$('examMonth').value=valid?String(Number(parts[1])):'';$('examYear').value=parts[0];$('examDate').value=valid?date:'';
 $('examMonth').dispatchEvent(new Event('change'));clearDateError()
}
function updateLimits(){$('examYear').placeholder=todayKey().slice(0,4)}

function catalogInit(){
 const select=$('catalogCourse'), items=globalThis.MASAR_CATALOG?.courses||[];
 for(const c of items){if(!c?.code||!c?.name)continue;const o=el('option','',c.code+' · '+c.name);o.value=c.code;o.dataset.name=c.name;select.append(o)}
 select.addEventListener('change',()=>{const o=select.selectedOptions[0];if(o?.dataset.name)$('courseName').value=o.dataset.name+' ('+o.value+')'});
}
function resetForm(){editing=null;$('deadlineTimeWrap').hidden=true;$('examForm').reset();setExamDate('');$('requiredHours').value=4;$('catalogCourse').dispatchEvent(new Event('change'));$('difficulty').dispatchEvent(new Event('change'));$('priority').dispatchEvent(new Event('change'));$('formTitle').textContent='أضف امتحاناً';$('saveExam').textContent='إضافة الامتحان';$('cancelEdit').hidden=true;updateLimits()}
function startEdit(c){editing=c.id;$('deadlineTimeWrap').hidden=!c.calendarKind;$('deadlineTime').value=validTime(c.deadlineTime)?c.deadlineTime:'';$('catalogCourse').value='';$('catalogCourse').dispatchEvent(new Event('change'));$('courseName').value=c.name;setExamDate(c.date);$('difficulty').value=c.difficulty;$('difficulty').dispatchEvent(new Event('change'));$('priority').value=c.priority;$('priority').dispatchEvent(new Event('change'));$('requiredHours').value=c.minutes/60;$('formTitle').textContent='تعديل الامتحان';$('saveExam').textContent='حفظ التعديلات';$('cancelEdit').hidden=false;$('examCard').scrollIntoView({block:'nearest',behavior:'smooth'});$('courseName').focus({preventScroll:true})}
function render(){
 const today=todayKey(),courses=[...state.courses].sort((a,b)=>a.date.localeCompare(b.date)||b.priority-a.priority||a.name.localeCompare(b.name,'ar'));
 const next=courses.filter(c=>!passed(c));
 const todaySessions=state.sessions.filter(s=>s.date===today),todayLeft=todaySessions.filter(s=>!s.complete);
 const remainingOverdue=state.sessions.filter(s=>!s.complete&&s.date<today);
 $('examCount').textContent=next.length;
 $('nextExam').textContent=next.length?(next[0].date===today?'أقرب موعد اليوم':diff(next[0].date,today)+' يوم حتى أقرب موعد'):'أضف موعد امتحانك';
 $('todayTotal').textContent=todayLeft.length;
 $('todayMinutes').textContent=todayLeft.length?minLabel(todayLeft.reduce((a,s)=>a+s.minutes,0))+' متبقية':todaySessions.length?'أنجزت جلسات اليوم':'لا توجد جلسات بعد';
 const target=courses.reduce((a,c)=>a+c.minutes,0),done=courses.reduce((a,c)=>a+Math.min(c.minutes,completed(c)),0),percent=target?Math.round(done/target*100):0;
 $('progressPercent').textContent=percent+'%';$('progressTrack').setAttribute('aria-valuenow',percent);$('progressBar').style.width=percent+'%';$('progressLabel').textContent=done+' من '+target+' دقيقة';
 $('coursesBadge').textContent=courses.length+' امتحان';
 $('todayBadge').textContent=todayLeft.length||'';$('overdueBadge').textContent=remainingOverdue.length||'';
 $('replan').disabled=courses.length===0;$('printPlan').disabled=courses.length===0;
 const examList=$('examList');examList.replaceChildren();
 if(!courses.length)examList.append(empty('ابدأ بأول امتحان','حدد الموعد والصعوبة وساعات المراجعة، ثم أضف المساق.'));
 for(const c of courses){
  const item=el('article','exam-item');item.style.setProperty('--accent',c.priority===3?'#ffb4cf':c.priority===2?'#c8b8ff':'#87f1d1');
  const body=el('div');body.append(el('h3','',c.name));const meta=el('div','exam-meta');
  meta.append(el('span','exam-tag',dateLabel(c.date)),el('span','exam-tag',diffLabels[c.difficulty]),el('span','exam-tag',priorityLabels[c.priority]+' · '+minLabel(c.minutes)));for(const label of calendarDetails(c))meta.append(el('span','exam-tag calendar-deadline',label));if(c.calendarCategory)meta.append(el('span','exam-tag calendar-category',String(c.calendarCategory).slice(0,100)));
  const days=diff(c.date,today);meta.append(el('span','exam-tag '+(days===0?'today':days<4?'urgent':''),days<0?'انتهى الموعد':days===0?'الموعد اليوم':'بعد '+days+' يوم'));
  body.append(meta);
  const p=el('div','exam-progress'),track=el('div','progress-track'),bar=el('span');const credit=Math.min(c.minutes,completed(c));bar.style.width=Math.round(credit/c.minutes*100)+'%';track.append(bar);p.append(track,el('small','',minLabel(credit)+' / '+minLabel(c.minutes)));body.append(p);
  const actions=el('div','exam-actions');actions.append(button('تعديل',()=>startEdit(c)),button('حذف',()=>{if(!confirm('حذف امتحان '+c.name+' وجلساته؟'))return;state.courses=state.courses.filter(x=>x.id!==c.id);state.sessions=state.sessions.filter(x=>x.courseId!==c.id);if(editing===c.id)resetForm();generate();toast('حُذف الامتحان وأُعيد ترتيب الخطة')},'planner-secondary danger'));item.append(body,actions);examList.append(item);
 }
 const warnings=[];
 const shortages=next.filter(c=>plannedCredit(c)<c.minutes);
 if(shortages.length)warnings.push('الوقت غير كافٍ لـ '+shortages.map(c=>c.name+' ('+minLabel(c.minutes-plannedCredit(c))+' غير موزعة)').join('، ')+'. زد الوقت اليومي أو عدّل الساعات المطلوبة. نخطط لإنهاء المراجعة قبل يوم الموعد لتجنب ضيق الوقت.');
 if(remainingOverdue.length)warnings.push('هناك '+remainingOverdue.length+' جلسة متأخرة. يمكنك إنجازها أو الضغط على إعادة التوزيع لنقل الوقت المتبقي إلى الأيام المتاحة.');
 if(storageWarning)warnings.push('حفظ الخطة على هذا المتصفح غير متاح.');
 $('capacityWarning').textContent=warnings.join(' ');$('capacityWarning').hidden=warnings.length===0;
 renderSchedule(courses,today,filter);
}
function renderSchedule(courses,today,activeFilter){
 const map=new Map();
 const ensure=day=>{if(!map.has(day))map.set(day,{sessions:[],exams:[]});return map.get(day)};
 for(const s of state.sessions){if(!getCourse(s.courseId))continue;if(activeFilter==='today'&&s.date!==today||activeFilter==='upcoming'&&s.date<=today||activeFilter==='overdue'&&(s.date>=today||s.complete))continue;ensure(s.date).sessions.push(s)}
 if(activeFilter!=='overdue')for(const c of courses){if(activeFilter==='today'&&c.date!==today||activeFilter==='upcoming'&&c.date<=today)continue;ensure(c.date).exams.push(c)}
 const target=$('schedule');target.replaceChildren();
 if(!map.size){
  const hints={today:['لا توجد جلسات اليوم','يمكنك عرض كل الأيام لرؤية برنامجك القادم.'],upcoming:['لا توجد جلسات قادمة','أضف امتحاناً أو عدّل وقت المراجعة.'],overdue:['رائع، لا توجد جلسات متأخرة','تابع إنجاز جلساتك في موعدها.'],all:['جدولك يبدأ هنا','أضف امتحانك الأول لتظهر جلساتك اليومية.']};target.append(empty(...hints[activeFilter]));return;
 }
 for(const [date,day] of [...map.entries()].sort(([a],[b])=>a.localeCompare(b))){
  const overdue=date<today&&day.sessions.some(s=>!s.complete);
  const card=el('article','day-card'+(date===today?' today-card':overdue?' overdue-card':''));
  const header=el('div','day-header'),h3=el('h3','',dateLabel(date));if(date===today||overdue)h3.append(el('span','day-label',date===today?'اليوم':'متأخر'));
  header.append(h3,el('small','',day.sessions.length?minLabel(day.sessions.reduce((a,s)=>a+s.minutes,0))+' · '+day.sessions.filter(s=>s.complete).length+'/'+day.sessions.length+' منجزة':'موعد مقرر'));card.append(header);
  for(const s of day.sessions){
   const c=getCourse(s.courseId), row=el('label','session-row'+(s.complete?' complete':''));
   const check=el('input');check.type='checkbox';check.checked=s.complete;check.setAttribute('aria-label','إنجاز '+c.name+'، '+dateLabel(s.date));check.dataset.session=s.id;
   check.addEventListener('change',()=>{s.complete=check.checked;s.completedOn=s.complete?todayKey():null;save();render();const replace=[...document.querySelectorAll('[data-session]')].find(e=>e.dataset.session===s.id);replace?.focus({preventScroll:true})});
   const desc=el('span','session-text');desc.append(el('strong','',c.name),el('small','',s.phase==='review'?'مراجعة ختامية · تلخيص وحل أسئلة':'مذاكرة وتطبيق · افهم الفكرة ثم تدرّب'));row.append(check,desc,el('span','session-time',minLabel(s.minutes)));card.append(row);
  }
  for(const c of day.exams)card.append(el('div','day-exam',(eventLabels[c.calendarKind]||eventLabels.exam)+': '+c.name+(validTime(c.deadlineTime)?' · '+c.deadlineTime+' (توقيت جهازك)':'')));
  target.append(card);
 }
}
$('examForm').addEventListener('submit',e=>{
 e.preventDefault();const date=syncExamDate(true);if(!date)return;const name=$('courseName').value.trim(),minutes=Math.round(Number($('requiredHours').value)*60),difficulty=Number($('difficulty').value),priority=Number($('priority').value);
 if(!name||!validateDate(date)||!Number.isInteger(minutes)||minutes<30||minutes>6000||minutes%SLOT!==0){toast('تحقق من الاسم والتاريخ وساعات المراجعة (من نصف ساعة إلى 100 ساعة).');return}
 if(!editing&&state.courses.length>=MAX_COURSES){toast('أضف حتى '+MAX_COURSES+' امتحاناً. احذف المواعيد القديمة لإضافة المزيد.');return}
 if(state.courses.some(x=>x.id!==editing&&x.name===name&&x.date===date)){toast('هذا الامتحان موجود بالفعل في هذا الموعد.');return}
 const edit=editing&&getCourse(editing);
 if(edit)Object.assign(edit,{name,date,minutes,difficulty,priority,...(edit.calendarKind?{deadlineTime:validTime($('deadlineTime').value)?$('deadlineTime').value:null}:{})});
 else state.courses.push({id:id(),name,date,minutes,difficulty,priority});
 resetForm();generate();toast(edit?'حُفظت تعديلات الامتحان وأُعيد التوزيع':'أُضيف الامتحان إلى خطة المراجعة');
});
for(const field of ['examDay','examYear'])$(field).addEventListener('input',()=>syncExamDate(false));$('examMonth').addEventListener('change',()=>syncExamDate(false));
$('difficulty').addEventListener('change',()=>{if(!editing)$('requiredHours').value=String(Number($('difficulty').value)*2)});
$('cancelEdit').addEventListener('click',resetForm);
$('capacityForm').addEventListener('submit',e=>{e.preventDefault();const value=Number($('dailyHours').value)*60;if(!Number.isInteger(value)||value<30||value>720||value%SLOT!==0){toast('اختر وقتاً من نصف ساعة إلى 12 ساعة بزيادة نصف ساعة.');return}state.dailyMinutes=value;generate();toast('حُفظ وقتك وأُعيد توزيع الجلسات')});
$('replan').addEventListener('click',()=>{generate();toast('أُعيد توزيع الجلسات غير المنجزة، مع الاحتفاظ بإنجازك')});
$('printPlan').addEventListener('click',()=>{const old=filter;filter='all';renderSchedule([...state.courses],todayKey(),'all');window.print();filter=old;render()});
document.querySelectorAll('.plan-tabs button').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;document.querySelectorAll('.plan-tabs button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));render()}));
function existingCalendar(event){return findCalendar(state.courses,event)}
$('calendarFile').addEventListener('change',async()=>{
 const f=$('calendarFile').files[0];calendarSelections=[];$('calendarEvents').replaceChildren();$('importEvents').hidden=true;
 if(!f)return;
 if(f.size>2*1024*1024){$('calendarStatus').textContent='اختر ملف تقويم بحجم أقل من 2 ميغابايت.';return}
 try{
  const result=parseIcs(await f.text()), eligible=result.events.filter(e=>validateDate(e.date)&&(!existingCalendar(e)||changedCalendar(existingCalendar(e),e)||e.kind==='open'));
  const available=eligible.filter(e=>e.kind!=='open');
  $('calendarStatus').textContent='اختر فقط مواعيد التسليم والإغلاق أو الأحداث التي تريد مراجعتها ('+available.length+' متاحة). مواعيد الفتح للمعلومة فقط. '+(result.events.length-eligible.length?result.events.length-eligible.length+' حدث قديم أو مكرر أو بعد سنة. ':'')+(result.errors?result.errors+' حدث تعذر تفسيره. ':'')+(result.repeats?'الأحداث المتكررة تعرض التاريخ المذكور فقط. ':'');
  for(const event of eligible){
   const existing=existingCalendar(event),isUpdate=changedCalendar(existing,event),opening=event.kind==='open';
   const label=el(opening?'div':'label','calendar-choice'+(opening?' calendar-opening':'')),desc=el('div');
   const kindTag=el('span','calendar-kind '+event.kind,eventLabels[event.kind]+(isUpdate?' · تحديث موعد موجود':''));
   desc.append(kindTag,el('strong','',event.name),el('small','',eventDescription(event)+' · '+event.detail));
   if(event.category)desc.append(el('small','calendar-course',(event.courseCode?event.courseCode+' · ':'')+event.category));
   if(event.related)desc.append(el('small','calendar-related',(event.related.kind==='open'?'يفتح: ':'يغلق: ')+eventDescription(event.related)));
   if(isUpdate)desc.append(el('small','calendar-related','الموعد السابق: '+eventDescription({date:existing.date,time:existing.deadlineTime})));
   if(opening)label.append(el('span','opening-marker','معلومة'));
   else{const check=el('input');check.type='checkbox';label.append(check);calendarSelections.push({event,check})}
   label.append(desc);$('calendarEvents').append(label);
  }
  $('importEvents').hidden=!available.length;
 }catch{$('calendarStatus').textContent='لم نتمكن من قراءة التقويم. جرّب ملف ICS صالحاً.'}
});
$('importEvents').addEventListener('click',()=>{
 let count=0,updated=0;
 for(const {event,check} of calendarSelections){
  if(!check.checked||event.kind==='open'||!validateDate(event.date))continue;
  const existing=existingCalendar(event);
  if(existing){
   if(!changedCalendar(existing,event))continue;
   Object.assign(existing,{name:event.name,date:event.date,...calendarMeta(event)});updated++;
  }else{
   if(state.courses.length>=MAX_COURSES)continue;
   state.courses.push({id:id(),name:event.name,date:event.date,difficulty:2,priority:2,minutes:240,...calendarMeta(event)});count++;
  }
  check.checked=false;check.disabled=true;check.closest('label').hidden=true;
 }
 if(!count&&!updated){toast('حدد موعداً جديداً أو تحديثاً أولاً.');return}
 if(editing)resetForm();generate();toast('أُضيف '+count+' موعد وحُدّث '+updated+'، مع الاحتفاظ بإنجازك.');
 $('calendarStatus').textContent='أُضيف '+count+' موعد وحُدّث '+updated+'. افتراضياً 4 ساعات لكل موعد جديد، ويمكن تعديلها.';
 $('importEvents').hidden=calendarSelections.every(x=>x.check.disabled);
});
catalogInit();updateLimits();$('dailyHours').value=state.dailyMinutes/60;
if(state.courses.length&&!state.sessions.length&&!state.generatedOn)generate();else render();
document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateLimits();render()}});
})();
