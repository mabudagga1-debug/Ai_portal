import assert from 'node:assert/strict';
import {radarSubscription,radarTick} from '../server/radar-background.mjs';
const token='a'.repeat(32),secret='b'.repeat(64),deviceId='12345678-1234-4234-9234-123456789012';
const env={RADAR_BACKGROUND_ENABLED:'true',RADAR_FREE_CONFIRMED:'true',RADAR_MOODLE_READONLY_APPROVED:'true',RADAR_DB_URL:'https://radardb.supabase.co',RADAR_MEDIA_URL:'https://media.supabase.co',RADAR_DB_SERVICE_KEY:'test-service',RADAR_MEDIA_ANON_KEY:'test-anon',RADAR_ENCRYPTION_KEY:Buffer.alloc(32,3).toString('base64'),RADAR_VAPID_PUBLIC:'test-pub',RADAR_VAPID_PRIVATE:'test-priv',RADAR_VAPID_SUBJECT:'mailto:test@example.invalid',CRON_SECRET:'c'.repeat(32)};
const fns=['core_webservice_get_site_info','core_enrol_get_users_courses','core_course_get_contents','mod_forum_get_forums_by_courses','mod_forum_get_forum_discussions'];
let row=null,newItem=false,notifications=[];
const realFetch=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url);if(u.hostname==='moodle.iugaza.edu.ps'){const fn=opts.body.get('wsfunction');assert.equal(opts.body.get('wstoken'),token);assert(fns.includes(fn));
 if(fn===fns[0])return Response.json({siteurl:'https://moodle.iugaza.edu.ps/',userid:1,functions:fns.map(name=>({name})),uploadfiles:0,downloadfiles:0});
 if(fn===fns[1])return Response.json([{id:1,fullname:'Course',visible:1}]);
 if(fn===fns[2])return Response.json([{visible:1,modules:[{id:10,name:'Old',modname:'resource',visible:1,uservisible:true},...(newItem?[{id:11,name:'New assignment',modname:'assign',visible:1,uservisible:true}]:[])]}]);
 if(fn===fns[3])return Response.json([]);
 throw Error('unexpected');}
 assert.equal(u.hostname,'radardb.supabase.co');
 if(opts.method==='POST'){row=JSON.parse(opts.body);return Response.json([row])}
 if(opts.method==='DELETE'){if(u.searchParams.has('device_id'))row=null;return Response.json([])}
 if(opts.method==='PATCH'){if(!row)return Response.json([]);row={...row,...JSON.parse(opts.body)};return Response.json([row])}
 return Response.json(row?[row]:[]);
};
const req=body=>new Request('https://masar.example/api/radar-subscription',{method:'POST',headers:{Origin:'https://masar.example',Authorization:'Bearer '+secret},body:JSON.stringify({deviceId,...body})});
const tick=()=>new Request('https://masar.example/api/radar-tick',{method:'POST',headers:{Authorization:'Bearer '+env.CRON_SECRET}});
const send=async (sub,payload)=>{notifications.push(JSON.parse(payload));assert.equal(sub.endpoint,'https://fcm.googleapis.com/fcm/send/demo')};
try{
 const registered=await radarSubscription(req({action:'register',subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/demo',keys:{p256dh:'a'.repeat(87),auth:'b'.repeat(22)}},courses:[],calendarUrl:null,moodle:{token,courses:[1]}}),env);
 assert.equal(registered.status,200);assert(row.payload&&!row.payload.includes(token));assert(!JSON.stringify(await registered.json()).includes(token));
 await radarTick(tick(),env,send);assert.equal(notifications.length,0);row.next_check=new Date(0).toISOString();
 newItem=true;await radarTick(tick(),env,send);assert.deepEqual(notifications,[{count:1}]);row.next_check=new Date(0).toISOString();
 await radarTick(tick(),env,send);assert.equal(notifications.length,1);
 const inbox=await (await radarSubscription(req({action:'moodle_inbox'}),env)).json();assert.equal(inbox.inbox.length,1);assert.equal(inbox.inbox[0].title,'New assignment');assert(!JSON.stringify(inbox).includes(token));
 await radarSubscription(req({action:'update',courses:[],moodle:null}),env);
 const removed=await (await radarSubscription(req({action:'moodle_inbox'}),env)).json();assert.equal(removed.connected,false);assert.deepEqual(removed.inbox,[]);
 console.log('PASS: encrypted registration, first background baseline, one generic push via injected test sender, dedup, authorized inbox, deletion');
}finally{globalThis.fetch=realFetch}
