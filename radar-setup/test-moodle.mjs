import assert from 'node:assert/strict';
import {listMoodleCourses,scanMoodle,diffMoodle,handleMoodle} from '../server/radar-moodle.mjs';
const TOKEN='a'.repeat(32);
const functions=['core_webservice_get_site_info','core_enrol_get_users_courses','core_course_get_contents','mod_forum_get_forums_by_courses','mod_forum_get_forum_discussions'];
let mode='baseline',extra=false,failCourse=false,failForum=false,calls=[];
const mock=async (url,options)=>{
 assert.equal(url,'https://moodle.iugaza.edu.ps/webservice/rest/server.php');assert.equal(options.method,'POST');assert.equal(options.redirect,'error');assert.equal(options.body.get('wstoken'),TOKEN);
 const fn=options.body.get('wsfunction');calls.push(fn);assert(functions.includes(fn));
 if(fn===functions[0])return Response.json({siteurl:'https://moodle.iugaza.edu.ps/',userid:42,fullname:'PRIVATE NAME',functions:[...functions,...(extra?['mod_assign_save_submission']:[])].map(name=>({name})),downloadfiles:0,uploadfiles:0});
 if(fn===functions[1])return Response.json([{id:1,fullname:'Discrete Mathematics',visible:1},{id:2,fullname:'Hidden',visible:0}]);
 if(fn===functions[2]){
  if(failCourse)return Response.json({exception:'error',errorcode:'error'});
  const modules=[{id:10,name:'Existing.pdf',modname:'resource',visible:1,uservisible:true,contents:[{type:'file',filename:'Existing.pdf',fileurl:'https://private.example/?token=SECRET',timemodified:mode==='edit'?2:1,filesize:123}]},{id:20,name:'Announcements',modname:'forum',visible:1,uservisible:true},{id:30,name:'Hidden quiz',modname:'quiz',visible:0,uservisible:false}];
  if(mode!=='baseline')modules.push({id:11,name:'New.pdf',modname:'resource',visible:1,uservisible:true},{id:12,name:'New Assignment',modname:'assign',visible:1,uservisible:true},{id:13,name:'New quiz',modname:'quiz',visible:1,uservisible:true});
  return Response.json([{id:100,visible:1,modules}]);
 }
 if(fn===functions[3])return Response.json([{id:50,type:'news',cmid:20},{id:99,type:'general',cmid:44}]);
 if(fn===functions[4]){if(failForum)return Response.json({exception:'error',errorcode:'error'});assert.equal(options.body.get('forumid'),'50');return Response.json({discussions:mode==='baseline'?[]:[{discussion:123,name:'New announcement',message:'PRIVATE BODY',created:1000,userfullname:'PRIVATE NAME'}],warnings:[]})}
 throw Error('unexpected');
};
const courses=await listMoodleCourses(TOKEN,mock);assert.deepEqual(courses,[{id:1,title:'Discrete Mathematics',code:''}]);extra=true;await assert.rejects(()=>listMoodleCourses(TOKEN,mock),/scope_not_readonly/);extra=false;
await assert.rejects(()=>scanMoodle(TOKEN,[2],mock),/access_denied/);
const a=await scanMoodle(TOKEN,[1],mock);assert.equal(a.snapshots[0].items.length,2);assert(!JSON.stringify(a).includes('SECRET'));assert(!JSON.stringify(a).includes('PRIVATE'));
const d1=diffMoodle({},a.snapshots);assert.equal(d1.changes.length,0);
mode='new';const b=await scanMoodle(TOKEN,[1],mock),d2=diffMoodle(d1.next,b.snapshots);assert.equal(d2.changes.length,4);assert.deepEqual(d2.changes.map(x=>x.kind),['file','assignment','quiz','announcement']);assert.equal(diffMoodle(d2.next,b.snapshots).changes.length,0);
mode='edit';const c=await scanMoodle(TOKEN,[1],mock),d3=diffMoodle(d2.next,c.snapshots);assert.equal(d3.changes.length,1);assert.equal(d3.changes[0].changed,true);
failCourse=true;const fail=await scanMoodle(TOKEN,[1],mock);assert.deepEqual(fail.failed,[1]);assert.deepEqual(diffMoodle(d3.next,fail.snapshots).next,d3.next);failCourse=false;
failForum=true;mode='baseline';const partial=await scanMoodle(TOKEN,[1],mock);assert.equal(partial.snapshots[0].items.length,2);assert.deepEqual(partial.failed,[1]);const partialBaseline=diffMoodle({},partial.snapshots);failForum=false;mode='new';const retry=await scanMoodle(TOKEN,[1],mock);assert.equal(diffMoodle(partialBaseline.next,retry.snapshots).changes.filter(c=>c.kind==='announcement').length,0);assert.equal(diffMoodle(partialBaseline.next,retry.snapshots).changes.length,3);
const req=(token,origin='https://masar.example')=>new Request('https://masar.example/api/radar-moodle',{method:'POST',headers:{Origin:origin},body:JSON.stringify({action:'connect',token})});
assert.equal((await handleMoodle(req(TOKEN),{},mock)).status,503);
assert.equal((await handleMoodle(req(TOKEN,'https://evil.example'),{RADAR_MOODLE_READONLY_APPROVED:'true'},mock)).status,403);
assert.equal((await handleMoodle(req('password'),{RADAR_MOODLE_READONLY_APPROVED:'true'},mock)).status,400);
assert.equal((await handleMoodle(req(TOKEN),{RADAR_MOODLE_READONLY_APPROVED:'true'},mock)).status,200);
console.log('PASS: dedicated scope, enrolled-only, hidden exclusion, 4 new kinds + updated file, baseline/dedupe, partial preservation, metadata-only, disabled/default, origin and invalid token');
