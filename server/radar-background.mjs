// Optional background notification service. Requires a separate private radar database and explicit free-tier activation.
import {createHash,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {sendNotification} from 'web-push';
import {fetchCalendar,validateCalendarURL} from './radar-calendar.mjs';
import {moodleEnabled,validMoodleToken,validMoodleCourses,listMoodleCourses,scanMoodle,diffMoodle} from './radar-moodle.mjs';
const TABLE='radar_devices', MAX_DEVICES=25, PERIOD=15*60*1000;const encoder=new TextEncoder();
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'}});
const digest=value=>createHash('sha256').update(String(value)).digest('hex');
const safeEq=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)};
const privateURL=value=>{try{const u=new URL(value);return u.protocol==='https:'&&/^[a-z0-9]+\.supabase\.co$/i.test(u.hostname)&&u.pathname==='/'&&!u.port&&!u.search&&!u.hash&&!u.username&&!u.password?u.origin:null}catch{return null}};
function config(env){
 if(env.RADAR_BACKGROUND_ENABLED!=='true'||env.RADAR_FREE_CONFIRMED!=='true')return null;
 const db=privateURL(env.RADAR_DB_URL),media=privateURL(env.RADAR_MEDIA_URL);
 const key=Buffer.from(env.RADAR_ENCRYPTION_KEY||'','base64');if(!db||!media||key.length!==32||!env.RADAR_DB_SERVICE_KEY||!env.RADAR_MEDIA_ANON_KEY||!env.RADAR_VAPID_PUBLIC||!env.RADAR_VAPID_PRIVATE||!env.RADAR_VAPID_SUBJECT||!env.CRON_SECRET||env.CRON_SECRET.length<24)return null;
 if(db===media)return null; // deliberately isolate student feed/push subscriptions from the original data project
 return {db,media,key,service:env.RADAR_DB_SERVICE_KEY,anon:env.RADAR_MEDIA_ANON_KEY,public:env.RADAR_VAPID_PUBLIC,private:env.RADAR_VAPID_PRIVATE,subject:env.RADAR_VAPID_SUBJECT,cron:env.CRON_SECRET,moodle:moodleEnabled(env)};
}
function seal(payload,key){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);const cipherText=Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);return [iv,cipher.getAuthTag(),cipherText].map(x=>x.toString('base64url')).join('.')}
function open(value,key){const [iv,tag,body]=String(value).split('.').map(x=>Buffer.from(x,'base64url'));const dc=createDecipheriv('aes-256-gcm',key,iv);dc.setAuthTag(tag);return JSON.parse(Buffer.concat([dc.update(body),dc.final()]).toString('utf8'))}
async function rest(cfg,query={},method='GET',body){
 const u=new URL(cfg.db+'/rest/v1/'+TABLE);for(const [k,v] of Object.entries(query))u.searchParams.set(k,v);
 const r=await fetch(u,{method,headers:{apikey:cfg.service,Authorization:'Bearer '+cfg.service,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000),cache:'no-store'});
 if(!r.ok)throw Error('storage_unavailable');return r.status===204?[]:r.json();
}
const courseList=input=>Array.isArray(input)&&input.length<=8&&input.every(x=>typeof x==='string'&&/^[A-Z]{2,6} ?\d{4}$/.test(x))?[...new Set(input)]:null;
function validSub(s){try{const u=new URL(s.endpoint);if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||s.endpoint.length>1800)return null;const h=u.hostname;const ok=h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h==='web.push.apple.com'||h.endsWith('.push.apple.com')||h.endsWith('.notify.windows.com');if(!ok||!s.keys||!/^[-_A-Za-z0-9]{80,100}$/.test(s.keys.p256dh||'')||!/^[-_A-Za-z0-9]{20,30}$/.test(s.keys.auth||''))return null;return {endpoint:u.href,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth}}}catch{return null}}
const expires=()=>new Date(Date.now()+30*86400000).toISOString();
const isDevice=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const bearer=request=>request.headers.get('authorization')?.match(/^Bearer ([a-zA-Z0-9_-]+)$/)?.[1]||'';
let limitAt=0,limitCount=0;
export async function radarSubscription(request,env=process.env){
 const cfg=config(env);
 if(request.method==='GET')return json({enabled:!!cfg,publicKey:cfg?.public||null,expiresDays:30,intervalMinutes:15,moodleEnabled:!!cfg?.moodle});
 if(!cfg)return json({error:'background_not_configured'},503);
 if(request.method!=='POST')return json({error:'method'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'origin'},403);
 const secret=bearer(request);if(!/^[a-f0-9]{64}$/i.test(secret))return json({error:'device_auth'},401);
 const now=Date.now();if(now-limitAt>=60000){limitAt=now;limitCount=0}if(limitCount++>=20)return json({error:'rate_limit'},429);
 let data;try{const raw=await request.text();if(raw.length>9000)return json({error:'too_large'},413);data=JSON.parse(raw)}catch{return json({error:'invalid_request'},400)}if(!isDevice(data?.deviceId))return json({error:'invalid_request'},400);
 const secretHash=digest(secret),deviceId=data.deviceId;
 const parseMoodle=async value=>{if(value===null)return null;if(!cfg.moodle||!validMoodleToken(value?.token)||!validMoodleCourses(value?.courses))throw Error('moodle_access');const accessible=await listMoodleCourses(value.token);if(value.courses.some(x=>!accessible.some(c=>c.id===x)))throw Error('moodle_access');return {token:value.token,courses:value.courses,seen:{},inbox:[],checkedAt:null,failed:[]}};
 try{
  if(data.action==='register'){
   const subscription=validSub(data.subscription),courses=courseList(data.courses),calendarUrl=data.calendarUrl==null?null:validateCalendarURL(data.calendarUrl);
   if(!subscription||!courses||(data.calendarUrl!=null&&!calendarUrl)||(!courses.length&&!calendarUrl&&!data.moodle))return json({error:'invalid_subscription'},400);
   const moodle=data.moodle?await parseMoodle(data.moodle):null;const payload=seal({subscription,courses,calendarUrl,seenCalendar:null,seenMedia:{},moodle},cfg.key);
   await rest(cfg,{},'POST',{device_id:deviceId,secret_hash:secretHash,endpoint_hash:digest(subscription.endpoint),payload,expires_at:expires(),next_check:new Date().toISOString(),updated_at:new Date().toISOString()});
   return json({enabled:true,expiresDays:30});
  }
  const rows=await rest(cfg,{device_id:'eq.'+deviceId,select:'device_id,secret_hash,payload,updated_at',limit:'1'});const row=rows?.[0];if(!row||!safeEq(row.secret_hash,secretHash)){if(data.action==='delete')return json({deleted:true});return json({error:'device_auth'},401)}
  if(data.action==='delete'){await rest(cfg,{device_id:'eq.'+deviceId,secret_hash:'eq.'+secretHash},'DELETE');return json({deleted:true})}
  if(data.action==='moodle_inbox'){const m=open(row.payload,cfg.key).moodle;return json({connected:!!m,enabled:cfg.moodle,checkedAt:m?.checkedAt||null,failed:m?.failed?.length||0,inbox:cfg.moodle?(m?.inbox||[]):[]})}
  if(data.action!=='update')return json({error:'invalid_request'},400);
  const courses=courseList(data.courses);if(!courses)return json({error:'invalid_courses'},400);
  const payload=open(row.payload,cfg.key);const calendarUrl=Object.hasOwn(data,'calendarUrl')?(data.calendarUrl==null?null:validateCalendarURL(data.calendarUrl)):payload.calendarUrl;
  if(Object.hasOwn(data,'calendarUrl')&&data.calendarUrl!=null&&!calendarUrl)return json({error:'invalid_link'},400);
  if(payload.calendarUrl!==calendarUrl)payload.seenCalendar=null;payload.calendarUrl=calendarUrl;
  if(Object.hasOwn(data,'moodle')){
   const next=await parseMoodle(data.moodle);
   if(next&&payload.moodle&&safeEq(next.token,payload.moodle.token)){const previous=payload.moodle;next.seen=Object.fromEntries(Object.entries(previous.seen||{}).filter(([id])=>next.courses.includes(Number(id))));next.inbox=(previous.inbox||[]).filter(x=>next.courses.includes(Number(x.id.split(':')[1])));}
   payload.moodle=next;
  }
  const seenMedia={};for(const c of courses)if(Object.hasOwn(payload.seenMedia||{},c))seenMedia[c]=payload.seenMedia[c];payload.seenMedia=seenMedia;payload.courses=courses;
  await rest(cfg,{device_id:'eq.'+deviceId,secret_hash:'eq.'+secretHash},'PATCH',{payload:seal(payload,cfg.key),updated_at:new Date().toISOString(),next_check:new Date().toISOString(),expires_at:expires()});
  return json({enabled:true});
 }catch{return json({error:'storage_unavailable'},503)}
}
async function fetchMedia(code,cfg){
 const u=new URL(cfg.media+'/rest/v1/course_media');u.searchParams.set('select','title,url');u.searchParams.set('course_code','eq.'+code);u.searchParams.set('limit','100');u.searchParams.set('order','created_at.desc');
 const r=await fetch(u,{headers:{apikey:cfg.anon,Authorization:'Bearer '+cfg.anon},redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store'});if(!r.ok)throw Error('media_unavailable');const rows=await r.json();if(!Array.isArray(rows))throw Error('media_unavailable');return rows.filter(x=>typeof x.title==='string'&&typeof x.url==='string').map(x=>digest(x.url+'|'+x.title));
}
const eventFingerprint=e=>digest([e.title,e.category,e.kind,e.iso,e.date,e.time].join('|'));
function upcoming(e,now){if(e.iso)return Date.parse(e.iso)>=now;return e.date>=new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Gaza'}).format(new Date(now))}
export function detectCalendar(prior,events,now=Date.now()){const seen={...(prior||{})};let count=0;for(const e of events){const next=eventFingerprint(e);if(prior&&upcoming(e,now)&&seen[e.id]!==next)count++;seen[e.id]=next}return {seen:Object.fromEntries(Object.entries(seen).slice(-1000)),count}}
export function detectMedia(prior,ids){const seen=new Set(prior||[]);let count=0;for(const id of ids){if(prior&&!seen.has(id))count++;seen.add(id)}return {seen:[...seen].slice(-1000),count}}
async function checkDevice(row,cfg,courseCache,send=sendNotification){
 let payload;try{payload=open(row.payload,cfg.key)}catch{return false;}const now=Date.now();let count=0,changed=false,good=false;
 if(payload.calendarUrl){try{const e=await fetchCalendar(payload.calendarUrl);const res=detectCalendar(payload.seenCalendar,e.events,now);payload.seenCalendar=res.seen;count+=res.count;changed=true;good=true}catch{}}
 for(const c of payload.courses){try{if(!courseCache.has(c))courseCache.set(c,fetchMedia(c,cfg));const ids=await courseCache.get(c);const res=detectMedia(payload.seenMedia[c],ids);payload.seenMedia[c]=res.seen;count+=res.count;changed=true;good=true}catch{}}
 if(cfg.moodle&&payload.moodle){try{
 const m=payload.moodle,scan=await scanMoodle(m.token,m.courses),res=diffMoodle(m.seen,scan.snapshots);
 m.seen=res.next;m.failed=scan.failed;m.checkedAt=scan.checkedAt;
 const latest=res.changes.map(x=>({...x,noticed:now}));m.inbox=[...latest,...(m.inbox||[])].slice(0,150);
 count+=latest.length;changed=true;good=good||scan.snapshots.length>0;
 }catch{payload.moodle.failed=payload.moodle.courses;changed=true}}
 if(count>0){try{
  await send(payload.subscription,JSON.stringify({count}),{vapidDetails:{subject:cfg.subject,publicKey:cfg.public,privateKey:cfg.private},TTL:900,urgency:'normal',timeout:12000});
 }catch(e){if(e.statusCode===410||e.statusCode===404){await rest(cfg,{device_id:'eq.'+row.device_id,updated_at:'eq.'+row.updated_at},'DELETE');return false}return false}}
 // Update condition avoids overwriting an intervening user action; old readings retained on transient failure.
 await rest(cfg,{device_id:'eq.'+row.device_id,updated_at:'eq.'+row.updated_at},'PATCH',{...(changed?{payload:seal(payload,cfg.key)}:{}),updated_at:new Date().toISOString(),next_check:new Date(Date.now()+PERIOD-60000).toISOString()});
 return good;
}
export async function radarTick(request,env=process.env,send=sendNotification){
 const cfg=config(env);if(!cfg)return json({enabled:false},503);
 if(request.method!=='POST'&&request.method!=='GET')return json({error:'method'},405);
 if(!safeEq(bearer(request),cfg.cron))return json({error:'unauthorized'},401);
 const now=new Date().toISOString();try{
  await rest(cfg,{expires_at:'lt.'+now},'DELETE');
  const rows=await rest(cfg,{next_check:'lte.'+now,expires_at:'gt.'+now,select:'device_id,payload,updated_at,next_check',order:'next_check.asc',limit:String(MAX_DEVICES)});
  // Claim due rows using an optimistic lock before sending anything. Overlapping ticks cannot claim the same row.
  const claimed=[];for(const row of rows){try{const stamp=new Date().toISOString();const lease=await rest(cfg,{device_id:'eq.'+row.device_id,updated_at:'eq.'+row.updated_at,next_check:'lte.'+now},'PATCH',{updated_at:stamp,next_check:new Date(Date.now()+5*60000).toISOString()});if(lease.length)claimed.push(lease[0])}catch{}}
  const courseCache=new Map();let checked=0;for(let i=0;i<claimed.length;i+=5){const out=await Promise.allSettled(claimed.slice(i,i+5).map(row=>checkDevice(row,cfg,courseCache,send)));checked+=out.filter(x=>x.status==='fulfilled'&&x.value).length}
  return json({checked,eligible:claimed.length});
 }catch{return json({error:'storage_unavailable'},503)}
}
