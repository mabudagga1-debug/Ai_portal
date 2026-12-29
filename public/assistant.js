(() => {
'use strict';
const catalog=window.MASAR_CATALOG, courses=catalog.courses, requirements=catalog.requirements;
const el=id=>document.getElementById(id), course=el('course'), question=el('question'), send=el('send'), form=el('askForm'), log=el('messages');
let mode='auto', enabled=false, provider='Groq', history=[], chatTurns=[], previousScope='';
const groups=[1,2,3,4].map(level=>{const g=document.createElement('optgroup');g.label='المستوى '+['','الأول','الثاني','الثالث','الرابع'][level];for(const c of courses.filter(x=>x.level===level)){const o=document.createElement('option');o.value=c.code;o.textContent=c.name+' · '+c.code;g.append(o)}return g});course.append(...groups);
const param=new URLSearchParams(location.search).get('course');if(param&&courses.some(c=>c.code===param))course.value=param;
const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact=s=>normalize(s).replace(/ /g,'');
const stop=new Set('بدي اريد أريد وين في عن من علي على مع او أو ال هذا هاي هاد كيف شو اشرح شرح لي ملف ملفات مصدر مصادر سلايدات محاضره محاضرات مساق ماده كتاب ابحث البحث بلاقي لاحظ مراجعة مراجعه الامتحان امتحان'.split(' ').map(normalize));
const tokens=s=>normalize(s).split(' ').filter(t=>t.length>1&&!stop.has(t));
function weight(q,text){const a=normalize(q),b=normalize(text),t=tokens(q);if(!a||!b)return 0;let score=b.includes(a)&&a.length>2?12:0;for(const x of t)if(b.includes(x))score+=x.length>=4?3:1;return score}
function courseRank(q,c){const cc=compact(c.code),query=compact(q);return (cc.length>3&&query.includes(cc)?45:0)+weight(q,c.name+' '+c.code)}
function result(kind,title,subtitle,href,rank=0,extra={}){return {kind,title,subtitle,href,rank,...extra}}
function courseURL(c){return c.type==='جامعة'?'requirements.html?q='+encodeURIComponent(c.name.replace(/\(([0-9]+)\)/,'$1').replace(/\(.*?\)/g,'').trim()):'index.html#course='+encodeURIComponent(c.code)}
function findCourses(q,scope){if(scope)return courses.filter(c=>c.code===scope);return courses.map(c=>({c,n:courseRank(q,c)})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n).slice(0,4).map(x=>x.c)}
async function search(q,scope){
 const matches=findCourses(q,scope);
 const reqq=scope?courses.find(c=>c.code===scope)?.name||q:q;
 let list=matches.map(c=>result('course',c.name,c.code+' · المستوى '+c.level,courseURL(c),scope?40:courseRank(q,c)));
 for(const f of requirements){let rank=weight(q,f.title+' '+f.subject)+weight(reqq,f.subject);if(rank>0&&(!scope||matches[0]?.type==='جامعة'||weight(q,f.title)>3))list.push(result('requirement',f.title,f.subject,f.href,rank+5))}
 const chosen=matches.filter(c=>c.type!=='جامعة').slice(0,scope?1:2);
 for(const c of chosen){
  try{
   const media=await window.getMasarMedia?.(c.code)??[];
   for(const m of media){
    const rank=weight(q,m.title+' '+(m.tags||[]).join(' '));const label=m.sample?'مثال في المعاينة':'مصدر في المساق';
    list.push(result(m.sample?'sample':'media',m.title,c.name+' · '+label,m.url,rank+(rank?18:scope?10:4),{sample:!!m.sample,contentMatch:rank>0}));
   }
  }catch{}
 }
 list.sort((a,b)=>b.rank-a.rank);
 const seen=new Set();list=list.filter(x=>{const k=x.href+'|'+x.title;if(seen.has(k))return false;seen.add(k);return true});
 return {items:list.slice(0,8),matches}
}
function allowedURL(href){try{let u=new URL(href,location.href);if(u.protocol!=='https:'&&u.origin!==location.origin)return '#';if(u.origin===location.origin||u.protocol==='https:')return u.href}catch{}return '#'}
function sourceNode(item){let a=el('sourceTemplate').content.firstElementChild.cloneNode(true);a.classList.add(item.kind);a.href=allowedURL(item.href);if(new URL(a.href).origin!==location.origin){a.target='_blank';a.rel='noopener noreferrer'}a.querySelector('.source-badge').textContent={course:'مساق',requirement:'ملف',media:'مصدر',sample:'مثال'}[item.kind]||'مصدر';a.querySelector('strong').textContent=item.title;a.querySelector('small').textContent=item.subtitle;return a}
function renderSide(items){el('sideSources').replaceChildren(...items.map(sourceNode));el('sourceCount').textContent=items.length;el('sourceEmpty').hidden=items.length>0}
function appendUser(q){let b=document.createElement('div');b.className='bubble user-bubble';b.textContent=q;log.append(b);return b}
function mathNode(tex,display=false){
 const n=document.createElement(display?'div':'span');n.className=display?'math-display':'math-inline';n.dir='ltr';
 try{if(window.katex){window.katex.render(tex,n,{displayMode:display,throwOnError:false,strict:'ignore',trust:false,output:'htmlAndMathml'});return n}}catch{}
 n.textContent=tex.replace(/\\(\{|\})/g,'$1').replace(/\\times/g,'×').replace(/\\in\b/g,'∈').replace(/\\forall/g,'∀').replace(/\\neq/g,'≠').replace(/\\to\b/g,'→').replace(/\\leq/g,'≤').replace(/\\geq/g,'≥');return n;
}
function inlineRich(parent,text,depth=0){
 if(depth>4){parent.append(document.createTextNode(text));return}
 const pattern=/(\*\*[^*\n]+\*\*|`[^`\n]+`|\$[^$\n]+\$|\\\([^\n]+?\\\))/g;let pos=0;
 for(const m of text.matchAll(pattern)){parent.append(document.createTextNode(text.slice(pos,m.index)));const raw=m[0];let n;
  if(raw.startsWith('**')){n=document.createElement('strong');inlineRich(n,raw.slice(2,-2),depth+1)}
  else if(raw.startsWith('`')){n=document.createElement('code');n.textContent=raw.slice(1,-1);n.dir='ltr'}
  else n=mathNode(raw.startsWith('$')?raw.slice(1,-1):raw.slice(2,-2));
  parent.append(n);pos=m.index+raw.length;
 }parent.append(document.createTextNode(text.slice(pos)));
}
function copyText(text,button){navigator.clipboard?.writeText(text).then(()=>{button.textContent='تم النسخ ✓';setTimeout(()=>button.textContent='نسخ',1800)}).catch(()=>{button.textContent='تعذر النسخ';setTimeout(()=>button.textContent='نسخ',1800)})}
function richText(text){
 const container=document.createElement('div');container.className='assistant-rich';let list=null,code=null,math=null;
 const lines=String(text).split(/\r?\n/);
 const cellSplit=l=>l.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim());
 for(let i=0;i<lines.length;i++){
  let raw=lines[i],line=raw.trim();
  if(line.startsWith('```')){list=null;if(code){code=null;continue}const wrap=document.createElement('div');wrap.className='answer-code';const header=document.createElement('div');header.className='code-head';let label=document.createElement('span');label.textContent=line.slice(3).trim()||'مثال توضيحي';const copy=document.createElement('button');copy.type='button';copy.textContent='نسخ';copy.className='reply-action';header.append(label,copy);const pre=document.createElement('pre');code=pre;copy.onclick=()=>copyText(pre.textContent,copy);wrap.append(header,pre);container.append(wrap);continue}
  if(code){code.append(document.createTextNode(raw+'\n'));continue}
  if(math){let end=math.end;if(line.endsWith(end)){math.lines.push(line.slice(0,-end.length));container.append(mathNode(math.lines.join('\n'),true));math=null;}else math.lines.push(raw);continue}
  if(line.startsWith('$$')||line.startsWith('\\[')){let start=line.startsWith('$$')?'$$':'\\[',end=start==='$$'?'$$':'\\]';let rest=line.slice(start.length);if(rest.endsWith(end)&&rest.length>=end.length)container.append(mathNode(rest.slice(0,-end.length),true));else math={end,lines:[rest]};list=null;continue}
  if(!line){list=null;continue}
  if(/^([-*_])\1{2,}$/.test(line)){list=null;container.append(document.createElement('hr'));continue}
  if(line.includes('|')&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i+1])){
   list=null;const wrap=document.createElement('div');wrap.className='answer-table';const table=document.createElement('table');const head=document.createElement('thead'),tr=document.createElement('tr');for(const cell of cellSplit(line)){const th=document.createElement('th');inlineRich(th,cell);tr.append(th)}head.append(tr);table.append(head);i++;const body=document.createElement('tbody');while(i+1<lines.length&&lines[i+1].includes('|')&&lines[i+1].trim()){i++;const row=document.createElement('tr');for(const cell of cellSplit(lines[i])){const td=document.createElement('td');inlineRich(td,cell);row.append(td)}body.append(row)}table.append(body);wrap.append(table);container.append(wrap);continue;
  }
  let m=line.match(/^(#{1,6})\s*(.+)$/);if(m){list=null;const h=document.createElement(m[1].length<=2?'h3':'h4');inlineRich(h,m[2]);container.append(h);continue}
  m=line.match(/^(?:([-*•])|(\d+[.)]))\s+(.+)$/);if(m){let tag=m[2]?'OL':'UL';if(!list||list.tagName!==tag){list=document.createElement(tag.toLowerCase());if(m[2]){let start=parseInt(m[2]);if(start>1)list.start=start}container.append(list)}let li=document.createElement('li');inlineRich(li,m[3]);list.append(li);continue}
  list=null;const p=document.createElement('p');inlineRich(p,line);container.append(p);
 }
 if(math)container.append(mathNode(math.lines.join('\n'),true));return container;
}
function appendAssistant(message,items,kind='مطابقة المصادر',options={}){
 let b=document.createElement('article');b.className='bubble assistant-bubble';let label=document.createElement('div');label.className='bubble-label';label.textContent=kind;b.append(label);
 if(options.pending){let p=document.createElement('div');p.className='thinking';p.textContent=message;let dots=document.createElement('span');dots.className='thinking-dots';dots.innerHTML='<i></i><i></i><i></i>';p.append(dots);b.append(p)}
 else if(kind.startsWith('مساعد مسار ·')){b.append(richText(message));let actions=document.createElement('div');actions.className='reply-actions';
  let copy=document.createElement('button');copy.type='button';copy.className='reply-action';copy.textContent='نسخ الإجابة';copy.onclick=()=>copyText(message,copy);actions.append(copy);
  let follow=document.createElement('button');follow.type='button';follow.className='reply-action';follow.textContent=options.truncated?'أكمل الشرح':'اسأل متابعة';follow.onclick=()=>{mode='ask';if(options.truncated)question.value='أكمل شرحك من النقطة التي توقفت عندها حتى النتيجة النهائية، دون تكرار ما سبق.';question.focus();question.scrollIntoView({block:'nearest'})};actions.append(follow);b.append(actions);
  if(options.truncated){let warning=document.createElement('p');warning.className='answer-limit';warning.textContent='توقفت الإجابة بسبب حد طول الرد. اضغط «أكمل الشرح» لمتابعة نفس السؤال.';b.append(warning)}
 }else{let p=document.createElement('div');p.textContent=message;b.append(p)}
 if(items?.length){let title=document.createElement('div');title.className='source-section-title';title.textContent='مصادر مقترحة · '+items.length;b.append(title);let grid=document.createElement('div');grid.className='inline-sources';grid.append(...items.map(sourceNode));b.append(grid)}log.append(b);return b
}
function scrollTo(b){b.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})}
function localReply(q,result,mode){let {items,matches}=result;let name=matches[0]?.name;let lead=items.length?'لقيت '+items.length+' نتيجة من فهرس الموقع'+(name?' مرتبطة بـ«'+name+'» أو بسؤالك':'')+'.':'ما لقيت تطابق واضح في الفهرس. جرّب اسم المساق أو الكلمة الأساسية.';
 if(mode==='study'&&name)return 'ابدأ من صفحة '+name+'، وافتح السلايدات أو المحاضرات ذات الصلة، ثم جرّب أسئلة التدريب إن وجدت. هذه خطوات مراجعة عامة وليست خطة مقررة من الدكتور.\n\n'+lead;
 if(mode==='ask'||mode==='quiz')return lead+'\n\nالشرح وتوليد الأسئلة بالذكاء الاصطناعي يحتاجان تفعيل النموذج. حاليًا هذه مطابقة للعناوين فقط؛ لم أقرأ محتوى الملفات.';
 return lead+(items.some(i=>i.sample)?'\nالمصادر المعلّمة «مثال» بيانات معاينة تجريبية.':'')+(items.some(i=>i.kind==='media'||i.kind==='sample')?'\nالمطابقة حسب اسم المصدر والوسوم، وليست بحثًا في محتوى الصفحات.':'');
}
function renderHistory(){let h=el('history');h.replaceChildren();if(!history.length){let p=document.createElement('p');p.textContent='ما في أبحاث سابقة.';h.append(p);return}for(const item of history){let b=document.createElement('button');b.type='button';b.className='recent';b.textContent=item.q;b.onclick=()=>{course.value=item.scope;question.value=item.q;question.focus()};h.append(b)}}
function remember(q,scope){history=[{q,scope},...history.filter(x=>x.q!==q||x.scope!==scope)].slice(0,5);try{localStorage.setItem('masar-assistant-recent',JSON.stringify(history))}catch{}renderHistory()}
try{let h=JSON.parse(localStorage.getItem('masar-assistant-recent')||'[]');if(Array.isArray(h))history=h.filter(x=>typeof x.q==='string'&&typeof x.scope==='string').slice(0,5)}catch{}renderHistory();el('clearHistory').onclick=()=>{history=[];try{localStorage.removeItem('masar-assistant-recent')}catch{}renderHistory()};
async function status(){try{let r=await fetch('/api/assistant-status',{cache:'no-store'});if(r.ok){let p=await r.json();enabled=p.enabled===true;provider=p.provider==='Gemini'?'Gemini':'Groq';}}catch{}let s=el('status');s.innerHTML='<i></i>'+(enabled?'المساعد الذكي متاح':'بحث المصادر · AI غير مفعّل');s.classList.toggle('ai',enabled);el('safetyNote').textContent=enabled?('يُرسل سؤالك والسياق الأخير وعناوين المصادر إلى '+provider+' للإجابة. '+(provider==='Gemini'?'قد تُستخدم بيانات الخطة المجانية لتحسين الخدمة. ':'')+'لا ترسل بيانات شخصية. تحقق من المراجع.'):'الردود الذكية بانتظار التفعيل؛ البحث يعمل مجانًا داخل فهرس العناوين. لا ترسل بيانات شخصية.'}status();
document.querySelectorAll('[data-prompt]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;const selected=courses.find(c=>c.code===course.value);let q=b.dataset.prompt;if(selected)q=q.replace('هذا المساق','مساق '+selected.name);question.value=q;question.focus()});
function inferMode(q){if(mode!=='auto')return mode;if(/(?:ابحث|أبحث|وين بلاقي|وين موجود|هات ملف|بدي ملف|اين الملف|أين الملف|دور على|رابط تحميل)/.test(q))return 'search';if(/مراجعة|مراجعه|رتب|ابدأ/.test(q)&&!/اشرح|ليش|ما الفرق/.test(q))return 'study';if(enabled||chatTurns.length||/اشرح|فهم|ليش|ما الفرق|ما هو|اختبر|أسئلة تدريب|كيف احل/.test(q))return 'ask';return 'search'}
el('newChat').addEventListener('click',()=>{chatTurns=[];log.replaceChildren();renderSide([]);el('welcome').hidden=false;el('conversationBar').hidden=true;question.value='';question.focus()});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(send.disabled)return;let q=question.value.trim();if(!q)return;let scope=course.value;if(scope!==previousScope){chatTurns=[];previousScope=scope}let chosenMode=inferMode(q);mode='auto';remember(q,scope);question.value='';send.disabled=true;send.setAttribute('aria-busy','true');el('welcome').hidden=true;el('conversationBar').hidden=false;el('newChat').disabled=true;let user=appendUser(q);scrollTo(user);
 const pending=appendAssistant(enabled&&chosenMode!=='search'?'جارٍ تحضير شرحك…':'ببحث عن المصادر المناسبة…',[],'مساعد مسار',{pending:true});
 try{
  let result=await search(q,scope);renderSide(result.items);
  let reply=localReply(q,result,chosenMode),kind='مطابقة المصادر',truncated=false;
  if(enabled&&chosenMode!=='search'){
   try{
    const res=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,course:result.matches[0]?.name||'غير محدد',mode:chosenMode,sources:result.items.filter(x=>!x.sample).map(x=>({title:x.title,subject:x.subtitle,kind:x.kind})),previous:chatTurns.slice(-2).map(t=>({question:t.question.slice(0,500),answer:t.answer.slice(0,1800)}))})});
    if(res.ok){const data=await res.json();if(typeof data.answer==='string'&&data.answer.trim()){reply=data.answer;kind='مساعد مسار · '+(data.provider==='Gemini'?'Gemini':'Groq');truncated=data.truncated===true;chatTurns.push({question:q.slice(0,500),answer:reply.length<=1800?reply:reply.slice(0,1300)+'\n…\n'+reply.slice(-450)});chatTurns=chatTurns.slice(-2)}else reply+='\nالذكاء الاصطناعي غير متاح الآن.';}
    else{reply+='\nالذكاء الاصطناعي غير متاح أو انتهت حصته المجانية. البحث يظل فعالًا.';}
   }catch{reply+='\nتعذر الاتصال بالنموذج. هذه نتائج البحث فقط.'}
  }
  pending.remove();let b=appendAssistant(reply,result.items,kind,{truncated});scrollTo(b);
 }catch{pending.remove();scrollTo(appendAssistant('تعذر البحث مؤقتًا. جرّب اسم المساق أو افتح الخطة مباشرة.',[]));}
 finally{send.disabled=false;el('newChat').disabled=false;send.removeAttribute('aria-busy');question.focus({preventScroll:true})}
});
})();
