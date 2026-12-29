(() => {
'use strict';
const $=id=>document.getElementById(id),KEY='masar-radar-v1',FEED='masar-radar-private-link-v1',BG='masar-radar-device-v1',INTERVAL=5*60*1000;
const initial=()=>({courses:[],media:{},calendar:null,moodle:null,updates:[]});let state=initial();try{const x=JSON.parse(localStorage.getItem(KEY)||'null');if(x&&Array.isArray(x.courses)&&x.media&&Array.isArray(x.updates))state={...initial(),...x};}catch{}
let link='',busy=false,filter='all',lastRun=0,swPromise=null,pushConfig=null,device=null;let moodleToken='',moodleCourses=[],moodleSelection=[],moodleConfig=null,moodleDemo=false,moodleDemoStep=0,moodleBackground=false;
try{link=localStorage.getItem(FEED)||'';device=JSON.parse(localStorage.getItem(BG)||'null')}catch{}
const safeCourse=code=>(window.MASAR_CATALOG?.courses||[]).find(c=>c.code===code);
const sortedCourses=(window.MASAR_CATALOG?.courses||[]).slice().sort((a,b)=>a.level-b.level||a.code.localeCompare(b.code));
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function save(){try{localStorage.setItem(KEY,JSON.stringify(state));}catch{$('radarStatus').textContent='تعذر حفظ البيانات على جهازك'}}
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670]/g,'').replace(/\s+/g,'').trim();
const displayDate=(iso,date,time)=>{if(iso){try{return new Intl.DateTimeFormat('ar-PS',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'Asia/Gaza'}).format(new Date(iso))}catch{}}return (date||'')+(time?' · '+time:'')};
const currentDate=()=>{const parts=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Gaza'}).formatToParts(new Date());const o=Object.fromEntries(parts.map(p=>[p.type,p.value]));return o.year+'-'+o.month+'-'+o.day};
const eventUpcoming=e=>e.iso?Date.parse(e.iso)>=Date.now():String(e.date)>=currentDate();
const kindLabels={open:'فتح نشاط',close:'إغلاق نشاط',deadline:'موعد تسليم',event:'حدث',file:'ملف جديد',changed:'موعد محدّث',activity:'نشاط جديد',announcement:'إعلان جديد',assignment:'واجب جديد',quiz:'اختبار جديد',contentChanged:'تحديث محتوى'};
function mark(kind,source,title,detail,href,id){state.updates.unshift({id:String(id),kind,source,title,detail,href,noticed:Date.now(),read:false});state.updates=state.updates.slice(0,150)}
function renderCourses(){
 $('courseSelected').replaceChildren();for(const code of state.courses){const c=safeCourse(code);if(!c)continue;const b=make('button','radar-chip',(c.name||code)+' ×');b.type='button';b.setAttribute('aria-label','إلغاء متابعة '+c.name);b.onclick=()=>{state.courses=state.courses.filter(x=>x!==code);delete state.media[code];save();render();void syncBackgroundIfActive()};$('courseSelected').append(b)}
 const q=normalize($('courseSearch').value);const matches=sortedCourses.filter(c=>!q||normalize(c.name+' '+c.code).includes(q)||normalize(c.code).replaceAll(' ','').includes(q.replaceAll(' ','')));
 $('courseChoices').replaceChildren();
 for(const c of matches.slice(0,40)){const b=make('button','radar-choice');b.type='button';b.setAttribute('aria-pressed',String(state.courses.includes(c.code)));b.append(make('span',null,c.name),make('span','code',c.code));b.onclick=()=>{if(state.courses.includes(c.code)){state.courses=state.courses.filter(x=>x!==c.code);delete state.media[c.code]}else if(state.courses.length<8){state.courses.push(c.code)}else{return toast('يمكنك متابعة 8 مساقات بحد أقصى')};save();render();void refresh(true);void syncBackgroundIfActive()};$('courseChoices').append(b)}
 if(!matches.length)$('courseChoices').append(make('div','radar-empty','ما لقينا مساق مطابق.'));
}
function renderFeed(){
 $('courseCount').textContent=state.courses.length;$('calendarCount').textContent=(state.calendar?.events||[]).filter(eventUpcoming).length;$('unreadCount').textContent=state.updates.filter(x=>!x.read).length;
 const visible=state.updates.filter(x=>filter==='all'||(filter==='unread'?!x.read:x.source===filter));$('updatesList').replaceChildren();
 if(!visible.length)$('updatesList').append(make('div','radar-empty','لا يوجد جديد هنا. اربط التقويم أو تابع مساقاتك ثم تحقّق من المستجدات.'));
 for(const x of visible){const row=make('article','radar-item'+(x.read?'':' unread'));row.append(make('span','radar-dot'+(x.read?' read':'')));const box=make('div');box.append(make('strong',null,x.title),make('small',null,(x.source==='moodle'?'تقويم Moodle':x.source==='moodle-content'?'محتوى Moodle':'مسار')+' · '+(kindLabels[x.kind]||'جديد')+' · '+x.detail));
 if(x.href){let url;try{url=new URL(x.href,location.href);if(url.origin===location.origin||url.origin==='https://moodle.iugaza.edu.ps'){const a=make('a',null,x.source.startsWith('moodle')?'افتح Moodle':'افتح المساق');a.href=url.href;a.onclick=()=>{x.read=true;save()};if(x.source.startsWith('moodle')){a.target='_blank';a.rel='noopener noreferrer'}box.append(a)}}catch{}}
 row.append(box);$('updatesList').append(row)}
 const upcoming=(state.calendar?.events||[]).filter(eventUpcoming);$('calendarEvents').replaceChildren();
 if(!upcoming.length)$('calendarEvents').append(make('div','radar-empty',state.calendar?'لا توجد أحداث قادمة ضمن نطاق التقويم الحالي.':'اربط تقويم Moodle أولاً.'));
 for(const e of upcoming.slice(0,100)){const row=make('article','event-row');const a=make('div');a.append(make('strong',null,e.title),make('small',null,(kindLabels[e.kind]||'حدث')+(e.category?' · '+e.category:'')));row.append(a,make('span','event-time',displayDate(e.iso,e.date,e.time)));$('calendarEvents').append(row)}
 $('calendarChecked').textContent=state.calendar?.checkedAt?'آخر فحص '+displayDate(state.calendar.checkedAt):'غير متصل';
 $('disconnectCalendar').hidden=!(link||state.calendar);$('calendarFeedback').textContent=link&&state.calendar?'متصل تقويمياً · رابط خاص':link?'الرابط جاهز للفحص':state.calendar?'آخر نتائج محفوظة؛ أعد الربط للتحديث.':'لا يوجد تقويم متصل.';
}
function render(){renderCourses();renderFeed();$('enableBackground').hidden=!pushConfig?.enabled||!!device;$('disableBackground').hidden=!device;renderMoodle()}
function toast(message){$('radarStatus').replaceChildren(make('i'),document.createTextNode(message))}
async function hash(value){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)));return [...bytes].slice(0,16).map(x=>x.toString(16).padStart(2,'0')).join('')}
function validateLink(value){try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='moodle.iugaza.edu.ps'&&u.pathname==='/calendar/export_execute.php'&&!u.username&&!u.password&&u.searchParams.has('authtoken')&&u.searchParams.has('userid')}catch{return false}}
const eventSignature=e=>[e.title,e.category,e.kind,e.iso,e.date,e.time].join('|');
async function inspectCalendar(){
 if(!link)return 0;const r=await fetch('/api/radar-calendar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:link}),cache:'no-store',signal:AbortSignal.timeout(32000)});const body=await r.json().catch(()=>({}));if(!r.ok||!Array.isArray(body.events))throw Error(r.status===400?'الرابط غير صالح أو ليس رابط التقويم.':r.status===429?'انتظر قليلاً ثم أعد الفحص.':'تعذر قراءة Moodle الآن؛ لم نحذف نتائجك السابقة.');
 const identity=await hash(link),old=state.calendar?.identity===identity?state.calendar:null;
 const seen={...(old?.seen||{})};let count=0;
 for(const e of body.events){if(!e?.id||!e.title)continue;const signature=eventSignature(e);if(old&&eventUpcoming(e)&&!seen[e.id]){mark(e.kind,'moodle',e.title,displayDate(e.iso,e.date,e.time)+(e.category?' · '+e.category:''),'https://moodle.iugaza.edu.ps/my/',e.id+'|'+signature);count++}else if(old&&seen[e.id]&&seen[e.id]!==signature&&eventUpcoming(e)){mark('changed','moodle',e.title,displayDate(e.iso,e.date,e.time),'https://moodle.iugaza.edu.ps/my/',e.id+'|'+signature);count++}seen[e.id]=signature}
 const entries=Object.entries(seen).slice(-1000);
 state.calendar={identity,events:body.events.slice(0,300),seen:Object.fromEntries(entries),checkedAt:body.checkedAt||new Date().toISOString()};return count;
}
async function inspectCourse(code){
 const rows=await window.getMasarMedia(code,{strict:true});if(!Array.isArray(rows))throw Error('files');let count=0;const prior=state.media[code],seen=new Set(prior||[]),valid=new Set();
 for(const item of rows){if(!item?.title||!item.url)continue;const id=await hash(String(item.url)+'|'+String(item.title));if(valid.has(id))continue;valid.add(id);if(prior&&!seen.has(id)){const course=safeCourse(code);mark('file','masar',String(item.title).slice(0,180),(course?.name||code)+(item.sample?' · مثال معاينة':''),'index.html#course='+encodeURIComponent(code),code+'|'+id);count++}seen.add(id)}
 if(state.courses.includes(code))state.media[code]=[...seen].slice(-1000);return count;
}
async function serviceWorker(){
 if(!('serviceWorker' in navigator)||!isSecureContext)return null;
 if(!swPromise)swPromise=navigator.serviceWorker.register('radar-sw.js',{scope:'./radar-notifications/'}).then(async reg=>{if(reg.active)return reg;await new Promise(resolve=>{const w=reg.installing||reg.waiting;if(!w)return resolve();const timer=setTimeout(resolve,4000);w.addEventListener('statechange',()=>{if(w.state==='activated'){clearTimeout(timer);resolve()}})});return reg}).catch(()=>null);
 return swPromise
}
async function notify(count){if(!count||!('Notification'in window)||Notification.permission!=='granted')return;const body='لديك '+count+' مستجدات دراسية. افتح الرادار للاطلاع.';const reg=await serviceWorker();try{if(reg?.active)await reg.showNotification('رادار مسار',{body,tag:'masar-radar',data:{target:'/radar.html'}});else new Notification('رادار مسار',{body})}catch{}}
async function refresh(manual=false){
 if(busy)return;if(!manual&&Date.now()-lastRun<INTERVAL-5000)return;if(!link&&!state.courses.length&&!moodleToken&&!moodleDemo&&!moodleBackground){toast('تابع مساقاً أو اربط تقويمك أو محتوى Moodle');return;}
 busy=true;$('refreshRadar').disabled=true;toast('جاري الفحص…');let count=0,moodleCount=0,errors=[];
 if(link){try{count+=await inspectCalendar()}catch(e){errors.push(e.message)}}
 if((moodleToken||moodleDemo)&&moodleSelection.length){try{moodleCount=await inspectMoodle();count+=moodleCount}catch(e){$('moodleFeedback').textContent=e.message;errors.push('تعذر فحص محتوى Moodle')}}
 if(device){try{await readMoodleInbox()}catch{}}
 for(const c of [...state.courses]){try{count+=await inspectCourse(c)}catch{errors.push('تعذر فحص أحد المساقات')}}
 lastRun=Date.now();busy=false;$('refreshRadar').disabled=false;save();render();
 if(errors.length){toast('اكتمل الفحص جزئياً');$('calendarFeedback').textContent=errors[0]}else toast(count?'وصل '+count+' مستجد':'آخر فحص: لا جديد');
 if(!device)void notify(count);else if(!moodleBackground)void notify(moodleCount); // Background-enabled devices receive server push; avoid duplicate local notifications.
}
$('courseSearch').addEventListener('input',renderCourses);$('markRead').onclick=()=>{state.updates.forEach(x=>x.read=true);save();renderFeed()};
document.querySelectorAll('.radar-filters button').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;for(const x of document.querySelectorAll('.radar-filters button'))x.setAttribute('aria-pressed',String(x===b));renderFeed()});
$('refreshRadar').onclick=()=>void refresh(true);
$('calendarLinkForm').addEventListener('submit',async e=>{e.preventDefault();const input=$('calendarLink').value.trim();if(!validateLink(input)){ $('calendarFeedback').textContent='ألصق رابط Moodle الرسمي الخاص بالتقويم، وليس كلمة مرور أو رابط تسجيل الدخول.';return}
 if(!link||input!==link){state.calendar=null;state.updates=state.updates.filter(x=>x.source!=='moodle')};link=input;$('calendarLink').value='';try{if($('rememberLink').checked)localStorage.setItem(FEED,link);else localStorage.removeItem(FEED)}catch{}save();await refresh(true);if(state.calendar)void syncBackgroundIfActive(true)});
$('disconnectCalendar').onclick=async()=>{if(device&&!(await disableBackground()))return;link='';state.calendar=null;state.updates=state.updates.filter(x=>x.source!=='moodle');try{localStorage.removeItem(FEED)}catch{}$('rememberLink').checked=false;save();render()};
$('allowNotifications').onclick=async()=>{if(!('Notification'in window)){ $('pushStatus').textContent='هذا المتصفح لا يدعم إشعارات الويب.';return }const perm=await Notification.requestPermission();$('pushStatus').textContent=perm==='granted'?'إذن الهاتف متاح. يعمل التنبيه أثناء متابعة الصفحة. تشغيل الخلفية يحتاج خدمة الخادم.': 'لم يتم منح إذن الإشعارات.';if(perm==='granted'){const reg=await serviceWorker();try{if(reg?.active)await reg.showNotification('رادار مسار',{body:'هذا إشعار تجريبي للتأكد من وصول التنبيهات.',tag:'masar-radar-test'});else new Notification('رادار مسار',{body:'هذا إشعار تجريبي.'})}catch{}}};
async function loadPushConfig(){try{const r=await fetch('/api/radar-subscription',{cache:'no-store'});if(r.ok)pushConfig=await r.json();}catch{}if(device)try{await readMoodleInbox()}catch{};if(pushConfig?.enabled)$('pushStatus').textContent=device?'متابعة الخلفية مفعلة لهذا الجهاز.':'خدمة الخلفية جاهزة؛ فعّلها إن رغبت بمشاركة رابطك واشتراك الإشعار المشفر مع الخادم.';render()}
function fromB64(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0))}
async function syncBackgroundIfActive(updateCalendar=false){if(!device||!pushConfig?.enabled)return;try{const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.secret},body:JSON.stringify({action:'update',deviceId:device.id,courses:state.courses,...(updateCalendar?{calendarUrl:link||null}:{})})});if(!r.ok)throw Error();}catch{$('pushStatus').textContent='تعذر تحديث اشتراك الخلفية. أوقفه وأعد تشغيله لاحقاً.'}}
$('enableBackground').onclick=async()=>{if(!pushConfig?.enabled||!('Notification'in window))return;if(!link&&!state.courses.length&&!(moodleToken&&moodleSelection.length)){toast('اختر مساقات أو اربط تقويماً أو محتوى Moodle أولاً');return}try{
 const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('لم يتم منح الإذن');
 const reg=await serviceWorker();if(!reg?.pushManager)throw Error('هذا المتصفح لا يدعم Web Push');let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:fromB64(pushConfig.publicKey)});
 const newDevice={id:crypto.randomUUID(),secret:[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('')};
 const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+newDevice.secret},body:JSON.stringify({action:'register',deviceId:newDevice.id,subscription:sub.toJSON(),calendarUrl:link||null,courses:state.courses,...(moodleToken&&moodleSelection.length?{moodle:{token:moodleToken,courses:moodleSelection}}:{})})});if(!r.ok)throw Error('تعذر تسجيل الاشتراك على الخادم');device=newDevice;moodleBackground=!!(moodleToken&&moodleSelection.length);localStorage.setItem(BG,JSON.stringify(device));$('pushStatus').textContent='تم تفعيل متابعة الخلفية لهذا الجهاز؛ الفحص دوري وقد يتأخر.';render();
 }catch(e){$('pushStatus').textContent=e.message||'تعذر تفعيل الإشعارات'}};
async function disableBackground(){if(!device)return;try{const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.secret},body:JSON.stringify({action:'delete',deviceId:device.id})});if(!r.ok)throw Error();const sub=await (await serviceWorker())?.pushManager?.getSubscription();await sub?.unsubscribe();device=null;moodleBackground=false;localStorage.removeItem(BG);$('pushStatus').textContent='أوقفت متابعة الخلفية ومسحت الاشتراك.';render();return true}catch{$('pushStatus').textContent='تعذر إيقاف الاشتراك؛ حاول مرة أخرى.';return false}}
$('disableBackground').onclick=()=>void disableBackground();

const moodleErrors={not_approved:'لم تُفعّل الجامعة الربط الرسمي بعد.',invalid_key:'المفتاح غير صالح لخدمة مسار.',scope_not_readonly:'هذا المفتاح ليس لخدمة مسار المحدودة للقراءة فقط. لا تستخدم مفتاح تطبيق Moodle.',access_denied:'تعذر الوصول. تحقق من صلاحيات الخدمة أو انتهاء المفتاح.',rate_limit:'انتظر قليلاً ثم أعد الفحص.'};
async function moodleRequest(action,token,courses){const r=await fetch('/api/radar-moodle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,...(courses?{courses}:{})}),cache:'no-store',signal:AbortSignal.timeout(85000)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(moodleErrors[j.error]||'تعذر فحص Moodle؛ بقيت النتائج السابقة.');return j}
function renderMoodle(){
 $('moodleLinkForm').hidden=!moodleConfig?.enabled||!!moodleToken||moodleBackground||moodleConfig?.demo;
 $('moodleDemo').hidden=!moodleConfig?.demo||moodleDemo;
 $('moodleChoices').hidden=!(moodleToken||moodleDemo);
 $('moodleControls').hidden=!(moodleToken||moodleDemo||moodleBackground||state.moodle);
 $('moodlePush').hidden=!(device&&pushConfig?.moodleEnabled&&moodleToken&&moodleSelection.length&&!moodleBackground);
}
function showMoodleCourses(){
 const list=$('moodleCourseList');list.replaceChildren();
 for(const c of moodleCourses){const b=make('button','radar-choice');b.type='button';b.setAttribute('aria-pressed',String(moodleSelection.includes(c.id)));b.append(make('span',null,c.title),make('span','code',c.code));b.onclick=()=>{if(moodleSelection.includes(c.id))moodleSelection=moodleSelection.filter(x=>x!==c.id);else if(moodleSelection.length<8)moodleSelection.push(c.id);else return toast('الحد الأقصى 8 مساقات');showMoodleCourses();renderMoodle()};list.append(b)}
}
function addMoodleChange(item,course,changed,eventId,noticed){
 if(state.updates.some(x=>x.id===eventId))return false;
 mark(changed?'contentChanged':item.kind,'moodle-content',item.title,course+(moodleDemo?' · مثال تجريبي':''),item.href,eventId);
 if(noticed)state.updates[0].noticed=noticed;return true;
}
function demoScan(){moodleDemoStep++;const items=[{id:'m:9001:1',signature:'one',title:'Chapter 5 – Trees.pdf',kind:'file',href:''}];if(moodleDemoStep>=2)items.push({id:'m:9001:2',signature:'two',title:'ملف جديد: Binary Search Tree.pdf',kind:'file',href:''},{id:'a:9001:3',signature:'three',title:'إعلان: مراجعة قبل الامتحان',kind:'announcement',href:''},{id:'m:9001:4',signature:'four',title:'واجب تدريبي جديد',kind:'assignment',href:''});return {snapshots:[{id:9001,title:'رياضيات متقطعة (تجريبي)',items,announcementsAvailable:true}],failed:[],checkedAt:new Date().toISOString()}}
async function inspectMoodle(){
 const result=moodleDemo?demoScan():await moodleRequest('scan',moodleToken,moodleSelection);
 const seen={...(state.moodle?.seen||{})};let count=0;
 for(const course of result.snapshots){const old=seen[course.id],next={...(old||{})};for(const item of course.items){const changed=!!next[item.id];if(old&&(item.kind!=='announcement'||old.__announcementsKnown)&&next[item.id]!==item.signature&&addMoodleChange(item,course.title,changed,item.id+':'+item.signature))count++;next[item.id]=item.signature}seen[course.id]={...Object.fromEntries(Object.entries(next).filter(([k])=>k!=='__announcementsKnown').slice(-4000)),__announcementsKnown:!!(old?.__announcementsKnown||course.announcementsAvailable)}}
 state.moodle={identity:state.moodle?.identity,seen,checkedAt:result.checkedAt,failed:result.failed?.length||0,demo:moodleDemo};$('moodleFeedback').textContent=(moodleDemo?'معاينة تجريبية فقط · ':'متابعة المحتوى · ')+(result.failed?.length?'تعذر فحص جزء من محتوى '+result.failed.length+' مساق؛ سنعيد المحاولة.':'آخر فحص '+displayDate(result.checkedAt)+' · '+count+' مستجد');return count;
}
async function readMoodleInbox(){
 if(!device)return;const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.secret},body:JSON.stringify({action:'moodle_inbox',deviceId:device.id}),cache:'no-store'});if(!r.ok)return;
 const j=await r.json();moodleBackground=!!j.connected;for(const item of (j.inbox||[]).slice().reverse())addMoodleChange(item,item.course,item.changed,item.eventId,item.noticed);
 if(moodleBackground)$('moodleFeedback').textContent=j.failed?'متابعة الخلفية: بعض المساقات تعذر فحصها.':j.checkedAt?'آخر فحص للخلفية '+displayDate(j.checkedAt):'تم ربط متابعة الخلفية، بانتظار أول فحص.';save();render();
}
async function loadMoodleConfig(){try{const r=await fetch('/api/radar-moodle',{cache:'no-store'});if(r.ok)moodleConfig=await r.json()}catch{};$('moodleMode').textContent=moodleConfig?.demo?'تجريبي':moodleConfig?.enabled?'قراءة فقط':'بانتظار الجامعة';if(!moodleBackground)$('moodleFeedback').textContent=moodleConfig?.demo?'هذه المعاينة لا تتصل بحسابك. جرّب 3 مستجدات افتراضية.':moodleConfig?.enabled?'أدخل مفتاح خدمة مسار المعتمدة.':'لم يُفعّل الربط الرسمي للجامعة؛ التقويم يعمل بشكل مستقل.';renderMoodle()}
$('moodleLinkForm').onsubmit=async e=>{e.preventDefault();if(moodleConfig?.demo||!moodleConfig?.enabled)return;const t=$('moodleToken').value.trim();$('moodleToken').value='';try{const j=await moodleRequest('connect',t);moodleToken=t;moodleCourses=j.courses;const identity=await hash(t);if(state.moodle?.demo||state.moodle?.identity!==identity){state.moodle={seen:{},identity};state.updates=state.updates.filter(x=>x.source!=='moodle-content')}moodleSelection=[];$('moodleFeedback').textContent='تم التحقق من صلاحية القراءة فقط. اختر مساقاتك.';showMoodleCourses();renderMoodle();save()}catch(e){$('moodleFeedback').textContent=e.message}};
$('moodleDemo').onclick=()=>{moodleDemo=true;moodleDemoStep=0;state.moodle=null;state.updates=state.updates.filter(x=>x.source!=='moodle-content');moodleCourses=[{id:9001,title:'رياضيات متقطعة (مثال)',code:'DEMO'}];moodleSelection=[9001];showMoodleCourses();renderMoodle();$('moodleFeedback').textContent='مثال محلي فقط. ابدأ المتابعة ثم اضغط تحقق الآن مرة ثانية.'};
$('moodleStart').onclick=async()=>{if(!moodleSelection.length)return toast('اختر مساقاً واحداً على الأقل');await refresh(true);renderMoodle()};
$('moodlePush').onclick=async()=>{if(!device||!moodleToken||!moodleSelection.length)return;try{const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.secret},body:JSON.stringify({action:'update',deviceId:device.id,courses:state.courses,moodle:{token:moodleToken,courses:moodleSelection}})});if(!r.ok)throw Error();moodleBackground=true;$('moodleFeedback').textContent='تم تسجيل متابعة محتوى Moodle بالخلفية بعد موافقتك.';renderMoodle()}catch{$('moodleFeedback').textContent='تعذر تسجيل متابعة المحتوى بالخلفية.'}};
$('moodleDisconnect').onclick=async()=>{if(moodleBackground&&device){try{const r=await fetch('/api/radar-subscription',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+device.secret},body:JSON.stringify({action:'update',deviceId:device.id,courses:state.courses,moodle:null})});if(!r.ok)throw Error()}catch{$('moodleFeedback').textContent='تعذر حذف ربط الخلفية؛ أعد المحاولة.';return}}moodleToken='';moodleDemo=false;moodleBackground=false;moodleCourses=[];moodleSelection=[];state.moodle=null;state.updates=state.updates.filter(x=>x.source!=='moodle-content');save();render();void loadMoodleConfig()};
void loadMoodleConfig();

if(link){$('rememberLink').checked=true;$('calendarFeedback').textContent='تم تحميل الرابط الخاص من هذا الجهاز.'}render();void loadPushConfig();if(link||state.courses.length)void refresh(true);
setInterval(()=>{if(document.visibilityState==='visible')void refresh(false)},INTERVAL);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh(false)});
})();
