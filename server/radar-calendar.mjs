// Server-only narrowly scoped Moodle calendar relay. No credentials, tokens, URLs or calendar data are logged.
const HOST='moodle.iugaza.edu.ps',PATH='/calendar/export_execute.php';
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function validateCalendarURL(input){
 if(typeof input!=='string'||input.length>1500)return null;
 try{
  const u=new URL(input);
  if(u.protocol!=='https:'||u.hostname!==HOST||u.port||u.username||u.password||u.hash||u.pathname!==PATH)return null;
  const allowed=new Set(['userid','authtoken','preset_what','preset_time','timestart','timeend']);
  const params=new URLSearchParams();
  for(const [key,value] of u.searchParams){if(!allowed.has(key)||params.has(key))return null;params.set(key,value)}
  if(!/^\d{1,12}$/.test(params.get('userid')||'')||!(/^[A-Za-z0-9_-]{24,128}$/.test(params.get('authtoken')||'')))return null;
  if(!/^(all|courses|groups|user|site|category)$/.test(params.get('preset_what')||'all'))return null;
  if(!/^(recentupcoming|recent|upcoming|month|week|custom|recentupcomingweek|thismonth|nextmonth)$/.test(params.get('preset_time')||'recentupcoming'))return null;
  for(const key of ['timestart','timeend'])if(params.has(key)&&!/^\d{1,12}$/.test(params.get(key)))return null;
  return 'https://'+HOST+PATH+'?'+params.toString();
 }catch{return null}
}
const clean=(s,n)=>String(s||'').replace(/\\[nN]/g,' ').replace(/\\([,;\\])/g,'$1').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
export function calendarKind(title){
 if(/\bopens?\b|يُ?فتح|يفتح|فتح الاختبار/i.test(title))return 'open';
 if(/\bcloses?\b|يُ?غلق|يغلق|إغلاق/i.test(title))return 'close';
 if(/\b(due|deadline)\b|مستحق|تسليم|آخر موعد/i.test(title))return 'deadline';return 'event';
}
function calendarStart(value,zone){
 const raw=String(value||'');
 let m=raw.match(/^(\d{4})(\d{2})(\d{2})$/);
 if(m){const date=m.slice(1).join('-');return {date,time:'',iso:'',allDay:true}}
 m=raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);if(!m)return null;
 const [,y,mo,d,h,mi,s,z]=m;const date=[y,mo,d].join('-'),clock=h+':'+mi;
 if(z){const dt=new Date(date+'T'+h+':'+mi+':'+s+'Z');if(!Number.isFinite(dt.getTime()))return null;return {date,time:clock,iso:dt.toISOString(),allDay:false}}
 // Floating / named time zone: retain source local time, never misrepresent it as UTC.
 return {date,time:clock,iso:'',zone:clean(zone,80),allDay:false};
}
async function digest(value){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].slice(0,16).map(x=>x.toString(16).padStart(2,'0')).join('')}
export async function parseRadarCalendar(raw){
 if(typeof raw!=='string'||!raw.trimStart().startsWith('BEGIN:VCALENDAR'))throw Error('not_calendar');
 const lines=raw.replace(/\r\n/g,'\n').replace(/\r/g,'\n').replace(/\n[ \t]/g,'').split('\n');let event=null,type='',skipped=0;const events=[],known=new Set();
 for(const l of lines){
  const begin=l.match(/^BEGIN:(VEVENT|VTODO)$/i);if(begin){event={};type=begin[1].toUpperCase();continue}
  if(event&&/^END:(VEVENT|VTODO)$/i.test(l)){
   const e=event;event=null;if(e.STATUS?.value?.toUpperCase()==='CANCELLED')continue;
   const field=type==='VTODO'?e.DUE||e.DTSTART:e.DTSTART;
   const start=calendarStart(field?.value,field?.zone),title=clean(e.SUMMARY?.value,180);
   if(!start||!title){skipped++;continue}
   const category=clean(e.CATEGORIES?.value,80),kind=calendarKind(title);
   const id=await digest((e.UID?.value||[title,category,start.date,start.time].join('|'))+'|'+kind);
   if(known.has(id))continue;known.add(id);
   events.push({id,title,category,kind,...start});if(events.length>=300){skipped++;break}continue;
  }
  if(!event)continue;const sep=l.indexOf(':');if(sep<1)continue;const [name,...attrs]=l.slice(0,sep).split(';');
  if(!['UID','SUMMARY','CATEGORIES','DTSTART','DUE','STATUS'].includes(name.toUpperCase())||event[name.toUpperCase()])continue;
  const zone=attrs.find(x=>x.startsWith('TZID='))?.slice(5).replace(/^"|"$/g,'')||'';
  event[name.toUpperCase()]={value:l.slice(sep+1),zone};
 }
 return {events:events.sort((a,b)=>(a.iso||a.date+'T'+a.time).localeCompare(b.iso||b.date+'T'+b.time)),skipped};
}
async function boundedText(r){
 const max=1024*1024;if(Number(r.headers.get('content-length'))>max)throw Error('feed_too_large');
 if(!r.body?.getReader)throw Error('feed_empty');let bytes=0,chunks=[];const reader=r.body.getReader();try{for(;;){const x=await reader.read();if(x.done)break;bytes+=x.value.length;if(bytes>max){await reader.cancel();throw Error('feed_too_large')}chunks.push(x.value)}}finally{reader.releaseLock()}
 const all=new Uint8Array(bytes);let at=0;for(const c of chunks){all.set(c,at);at+=c.length}return new TextDecoder().decode(all);
}
export async function fetchCalendar(input,fetchImpl=fetch){
 const url=validateCalendarURL(input);if(!url)throw Error('invalid_link');
 const r=await fetchImpl(url,{method:'GET',redirect:'manual',cache:'no-store',headers:{Accept:'text/calendar'},signal:AbortSignal.timeout(25000)});
 if(!r.ok||r.status>=300)throw Error('feed_unavailable');
 return parseRadarCalendar(await boundedText(r));
}
let limiterStart=0,limiterCount=0;
export async function handleRadarCalendar(request,env,fetchImpl=fetch){
 const u=new URL(request.url);if(u.pathname!=='/api/radar-calendar')return null;
 if(request.method!=='POST')return response({error:'method'},405);
 const origin=request.headers.get('origin');if(origin&&origin!==u.origin)return response({error:'origin'},403);
 let body;try{const raw=await request.text();if(raw.length>1800)return response({error:'invalid_link'},413);body=JSON.parse(raw)}catch{return response({error:'invalid_link'},400)}
 if(!validateCalendarURL(body?.url))return response({error:'invalid_link'},400);
 const now=Date.now();if(now-limiterStart>60000){limiterStart=now;limiterCount=0}if(limiterCount>=25)return response({error:'rate_limit'},429);limiterCount++;
 try{const result=await fetchCalendar(body.url,fetchImpl);return response({...result,checkedAt:new Date().toISOString()})}
 catch(e){return response({error:e.message==='feed_too_large'?'feed_too_large':'feed_unavailable'},503)}
}
