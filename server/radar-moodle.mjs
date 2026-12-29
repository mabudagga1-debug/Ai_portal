// Official IUG Moodle REST web service. Dedicated, university-approved read-only service ONLY.
const ORIGIN='https://moodle.iugaza.edu.ps', ENDPOINT=ORIGIN+'/webservice/rest/server.php';
const REQUIRED=['core_webservice_get_site_info','core_enrol_get_users_courses','core_course_get_contents','mod_forum_get_forums_by_courses','mod_forum_get_forum_discussions'];
const ALLOWED=new Set(REQUIRED);
const MAX_COURSES=8, MAX_ITEMS=2000;
export const validMoodleToken=t=>typeof t==='string'&&/^[a-f0-9]{32}$/i.test(t);
export const moodleEnabled=env=>env.RADAR_MOODLE_READONLY_APPROVED==='true';
const id=x=>Number.isSafeInteger(Number(x))&&Number(x)>0?Number(x):null;
export const validMoodleCourses=x=>Array.isArray(x)&&x.length>0&&x.length<=MAX_COURSES&&x.every(v=>typeof v==='number'&&id(v)!==null)&&new Set(x).size===x.length;
const clean=(x,n=180)=>String(x??'').replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const hash=async x=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))))].map(b=>b.toString(16).padStart(2,'0')).join('');
const stop=code=>{const e=new Error(code);throw e};
async function call(token,fn,params={},fetchImpl=fetch){
 if(!ALLOWED.has(fn)||!validMoodleToken(token))stop('invalid_key');
 const body=new URLSearchParams({wstoken:token,wsfunction:fn,moodlewsrestformat:'json',...params});
 let r;try{r=await fetchImpl(ENDPOINT,{method:'POST',body,headers:{Accept:'application/json'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(7000)})}catch{stop('moodle_unavailable')}
 if(!r.ok||!r.body?.getReader)stop('moodle_unavailable');
 const rd=r.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await rd.read();if(done)break;size+=value.length;if(size>4*1024*1024){await rd.cancel();stop('response_too_large')}chunks.push(value)}}finally{rd.releaseLock()}
 const all=new Uint8Array(size);let offset=0;for(const c of chunks){all.set(c,offset);offset+=c.length}
 let data;try{data=JSON.parse(new TextDecoder().decode(all))}catch{stop('moodle_unavailable')}
 if(data?.exception||data?.errorcode)stop(['invalidtoken','accessexception','webservice_access_exception'].includes(data.errorcode)?'access_denied':'moodle_unavailable');
 return data;
}
export async function listMoodleCourses(token,fetchImpl=fetch){
 const user=await call(token,'core_webservice_get_site_info',{},fetchImpl);
 // Reject ordinary Mobile tokens, admin keys and any service with additional functions.
 const functions=Array.isArray(user?.functions)?user.functions.map(x=>x?.name):[];
 let site;try{site=new URL(user?.siteurl)}catch{stop('access_denied')}
 if(site.origin!==ORIGIN||site.pathname!=='/'||!id(user?.userid))stop('access_denied');
 if(!REQUIRED.every(f=>functions.includes(f))||functions.some(f=>!ALLOWED.has(f))||[1,'1',true].includes(user?.downloadfiles)||[1,'1',true].includes(user?.uploadfiles))stop('scope_not_readonly');
 const rows=await call(token,'core_enrol_get_users_courses',{userid:String(user.userid),returnusercount:'0'},fetchImpl);
 if(!Array.isArray(rows))stop('moodle_unavailable');
 return rows.filter(c=>id(c.id)&&c.visible!==0&&c.visible!==false).slice(0,100).map(c=>({id:id(c.id),title:clean(c.fullname||c.shortname),code:clean(c.shortname,80)}));
}
async function scanCourse(token,course,fetchImpl){
 const sections=await call(token,'core_course_get_contents',{courseid:String(course.id)},fetchImpl);
 if(!Array.isArray(sections))stop('moodle_unavailable');
 const items=[],modules=new Map();
 for(const section of sections){
  if(section.visible===0||section.uservisible===false)continue;
  for(const m of section.modules||[]){
   if(!id(m.id)||m.uservisible===false||m.uservisible===0||m.visible===0||m.visible===false||m.available===false)continue;
   const type=clean(m.modname,35),title=clean(m.name||type);if(!title||!type||!/^\w+$/.test(type))continue;
   modules.set(id(m.id),m);
   const parts=Array.isArray(m.contents)?m.contents.filter(f=>f?.type==='file'||f?.type==='url').map(f=>[String(f.type),String(f.filename||''),String(f.filepath||''),f.filesize||0,f.timemodified||0,f.contenthash||'']).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):[];
   const signature=await hash([title,type,m.description||'',m.timemodified||0,parts]);
   items.push({id:'m:'+course.id+':'+id(m.id),signature,title,kind:['resource','folder','url','page','book','imscp'].includes(type)?'file':type==='assign'?'assignment':type==='quiz'?'quiz':'activity',href:ORIGIN+'/mod/'+type+'/view.php?id='+id(m.id)});
   if(items.length>MAX_ITEMS)stop('course_too_large');
  }
 }
 // Only news/announcement forums, not students' conversations; no authors or post body returned.
 let announcementsAvailable=true;const announcementItems=[];try{
 const forums=await call(token,'mod_forum_get_forums_by_courses',{'courseids[0]':String(course.id)},fetchImpl);
 if(!Array.isArray(forums))stop('moodle_unavailable');
 const news=forums.filter(f=>f.type==='news'&&id(f.id)&&modules.has(id(f.cmid)));
 if(news.length>3)stop('course_too_large');
 for(const f of news){
  const result=await call(token,'mod_forum_get_forum_discussions',{forumid:String(f.id),page:'0',perpage:'100'},fetchImpl);
  if(!Array.isArray(result?.discussions)||result.warnings?.length)stop('announcements_unavailable');
  for(const d of result.discussions){
   if(!id(d.discussion||d.id))continue;
   const title=clean(d.name||d.subject);if(!title)continue;
   announcementItems.push({id:'a:'+course.id+':'+id(d.discussion||d.id),signature:await hash([title,d.message||'',d.created||0]),title,kind:'announcement',href:ORIGIN+'/mod/forum/discuss.php?d='+id(d.discussion||d.id)});
  }
 }
 }catch{announcementsAvailable=false}
 if(announcementsAvailable)items.push(...announcementItems);
 return {id:course.id,title:course.title,items,announcementsAvailable,announcementWindow:100};
}
export async function scanMoodle(token,selected,fetchImpl=fetch){
 if(!validMoodleCourses(selected))stop('invalid_courses');
 const courses=await listMoodleCourses(token,fetchImpl);
 const byId=new Map(courses.map(c=>[c.id,c]));
 if(selected.some(c=>!byId.has(c)))stop('access_denied');
 const snapshots=[],failed=[];
 for(let i=0;i<selected.length;i+=4){
  const batch=selected.slice(i,i+4),out=await Promise.allSettled(batch.map(c=>scanCourse(token,byId.get(c),fetchImpl)));
  out.forEach((x,n)=>x.status==='fulfilled'?(snapshots.push(x.value),!x.value.announcementsAvailable&&failed.push(batch[n])):failed.push(batch[n]));
 }
 return {snapshots,failed,checkedAt:new Date().toISOString()};
}
export function diffMoodle(prior,snapshots){
 const next={...prior},changes=[];
 for(const course of snapshots){
  const old=prior?.[course.id],seen={...(old||{})};
  for(const item of course.items){
   if(old&&(item.kind!=='announcement'||old.__announcementsKnown)&&seen[item.id]!==item.signature)changes.push({...item,course:course.title,changed:!!seen[item.id],eventId:item.id+':'+item.signature});
   seen[item.id]=item.signature;
  }
  next[course.id]={...Object.fromEntries(Object.entries(seen).filter(([k])=>k!=='__announcementsKnown').slice(-4000)),__announcementsKnown:!!(old?.__announcementsKnown||course.announcementsAvailable)};
 }
 return {next,changes};
}
const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
let start=0,count=0;
export async function handleMoodle(request,env=process.env,fetchImpl=fetch){
 if(request.method==='GET')return json({enabled:moodleEnabled(env),maxCourses:MAX_COURSES});
 if(!moodleEnabled(env))return json({error:'not_approved'},503);
 if(request.method!=='POST')return json({error:'method'},405);
 if(request.headers.get('origin')!==new URL(request.url).origin)return json({error:'origin'},403);
 if(Date.now()-start>=60000){start=Date.now();count=0}if(count++>=20)return json({error:'rate_limit'},429);
 try{
  const raw=await request.text();if(raw.length>2000)return json({error:'invalid_request'},400);
  const body=JSON.parse(raw);if(!validMoodleToken(body.token))return json({error:'invalid_key'},400);
  if(body.action==='connect')return json({courses:await listMoodleCourses(body.token,fetchImpl)});
  if(body.action==='scan')return json(await scanMoodle(body.token,body.courses,fetchImpl));
  return json({error:'invalid_request'},400);
 }catch(e){const allowed=['invalid_key','access_denied','scope_not_readonly','invalid_courses','moodle_unavailable','response_too_large'];return json({error:allowed.includes(e.message)?e.message:'moodle_unavailable'},['access_denied','scope_not_readonly'].includes(e.message)?403:503)}
}
