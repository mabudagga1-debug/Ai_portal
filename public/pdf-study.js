import * as pdfjs from './pdf-vendor/pdf.min.mjs';
import {searchPages} from './pdf-search.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./pdf-vendor/pdf.worker.min.mjs',import.meta.url).href;
const vendor=new URL('./pdf-vendor/',import.meta.url);
const $=id=>document.getElementById(id);
const MAX_BYTES=40*1024*1024,MAX_FILES=6,MAX_PAGES=450,MAX_CHARS=45000,MAX_TOTAL_CHARS=5_000_000;
const docs=[];let libraryItem=null;let seq=0,busy=false,availableAI=false,explaining=false,provider='',results=[],searchQuery='',selection=new Map();
const timeoutSignal=ms=>{if(typeof AbortSignal.timeout==='function')return AbortSignal.timeout(ms);const c=new AbortController();setTimeout(()=>c.abort(),ms);return c.signal};
const make=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n};
function feedback(message,error=false){$('loadMessage').textContent=message;$('loadMessage').classList.toggle('error',error)}
function progress(label,value,max=1){$('loading').hidden=false;$('loadLabel').textContent=label;$('loadProgress').max=max;$('loadProgress').value=value}
function setBusy(value){busy=value;$('pdfFiles').disabled=value;$('fetchPdf').disabled=value;$('readLibraryPdf').disabled=value;$('clearFiles').disabled=value||!docs.length;$('searchPdf').disabled=value||!docs.some(x=>x.pages.length);$('loading').hidden=!value}
function formatSize(n){return n<1024*1024?Math.max(1,Math.round(n/1024))+' KB':(n/1024/1024).toFixed(n>=10*1024*1024?0:1)+' MB'}
function titleFromURL(raw){try{const u=new URL(raw);return decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()||'ملف PDF').slice(0,100)}catch{return 'ملف PDF'}}
function safeTitle(s){return String(s||'ملف PDF').trim().slice(0,100)||'ملف PDF'}
function validURL(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password)throw Error('أضف رابط HTTPS مباشر بدون بيانات دخول.');return u.href}
function signature(bytes){const head=new TextDecoder('latin1').decode(bytes.slice(0,1024));return head.includes('%PDF-')}
async function fetchBytes(url){
 const response=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',signal:timeoutSignal(45000)});
 if(!response.ok)throw Error('تعذّر الوصول لرابط الملف. نزّله ثم أضفه محليًا.');
 if(response.url&&new URL(response.url).protocol!=='https:')throw Error('الرابط غير آمن.');
 const length=Number(response.headers.get('content-length'));if(length>MAX_BYTES)throw Error('الملف أكبر من 40 MB.');
 if(!response.body){const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength>MAX_BYTES)throw Error('الملف أكبر من 40 MB.');return bytes}
 const reader=response.body.getReader();let total=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_BYTES){await reader.cancel();throw Error('الملف أكبر من 40 MB.')}chunks.push(value);if(length>0)progress('جارٍ جلب الملف…',Math.min(total,length),length)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(total);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}return bytes;
}
async function indexPDF(bytes,name){
 if(bytes.byteLength>MAX_BYTES)throw Error('الملف أكبر من 40 MB.');
 if(!signature(bytes))throw Error('هذا المصدر ليس ملف PDF صالحًا.');
 // Make a Blob first: PDF.js may transfer the input buffer to its worker.
 const localBlob=new Blob([bytes],{type:'application/pdf'});
 const task=pdfjs.getDocument({data:bytes,useSystemFonts:true,isEvalSupported:false,cMapUrl:new URL('cmaps/',vendor).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',vendor).href,enableXfa:false,disableFontFace:true});
 let pdf;try{pdf=await task.promise}catch(err){try{await task.destroy()}catch{};if(err?.name==='PasswordException')throw Error('هذا الملف محمي بكلمة مرور؛ افتح نسخة غير محمية أولًا.');throw Error('تعذّر قراءة PDF. جرّب نسخة أخرى من الملف.')}
 const pages=[];let empty=0,failed=0,truncatedPages=false,truncatedText=false,totalChars=0;
 try{
   const count=Math.min(pdf.numPages,MAX_PAGES);truncatedPages=pdf.numPages>count;
   for(let i=1;i<=count;i++){
    progress('قراءة '+name+' · صفحة '+i+' من '+count,i,count);
    try{
     const p=await pdf.getPage(i);const content=await p.getTextContent({includeMarkedContent:false});
     let text=content.items.filter(x=>typeof x.str==='string').map(x=>x.str+(x.hasEOL?'\n':' ')).join('').replace(/\s+/g,' ').trim();
     if(text.length>MAX_CHARS){text=text.slice(0,MAX_CHARS);truncatedText=true}
     if(totalChars+text.length>MAX_TOTAL_CHARS){truncatedPages=true;break}
     if(!text)empty++;else {pages.push({number:i,text});totalChars+=text.length}
     p.cleanup();
    }catch{failed++}
   }
   return {id:String(++seq),name:safeTitle(name),size:localBlob.size,total:pdf.numPages,pages,empty,failed,truncatedPages,truncatedText,url:URL.createObjectURL(localBlob)};
 }finally{await pdf.destroy()}
}
async function addFiles(files){
 if(busy)return feedback('انتظر انتهاء قراءة الملف الحالي.',true);
 const list=[...files];if(!list.length)return;setBusy(true);
 const messages=[];let failures=0;
 try{for(const f of list){
  if(docs.length>=MAX_FILES){messages.push('وصلت للحد: 6 ملفات.');failures++;break}
  try{if(f.size>MAX_BYTES)throw Error('الملف أكبر من 40 MB.');progress('جارٍ فتح '+safeTitle(f.name)+'…',0,1);const doc=await indexPDF(new Uint8Array(await f.arrayBuffer()),safeTitle(f.name));docs.push(doc);messages.push(doc.name+': '+doc.pages.length+' صفحة بنص مقروء.');renderFiles()}catch(e){failures++;messages.push(safeTitle(f.name)+': '+(e.message||'تعذّرت القراءة.'))}
 }}finally{setBusy(false);feedback(messages.join(' '),failures>0);renderFiles();if(searchQuery)runSearch(searchQuery)}
}
function renderFiles(){
 $('fileCount').textContent=docs.length;const list=$('fileList');list.replaceChildren();
 for(const d of docs){
  const row=make('div','file-item'),icon=make('span','pdf-icon','PDF'),info=make('div','file-info'),name=make('strong',null,d.name);name.dir='auto';info.append(name,make('small',null,d.pages.length+' من '+d.total+' صفحة بنص مقروء · '+formatSize(d.size)));
  if(!d.pages.length)info.append(make('small','warn','لا توجد طبقة نصية قابلة للبحث؛ قد يكون الملف مصوّرًا.'));
  else if(d.empty||d.failed)info.append(make('small','warn',((d.empty+d.failed))+' صفحة بلا نص أو تعذّرت قراءتها.'));
  if(d.truncatedPages||d.truncatedText)info.append(make('small','warn','تمت قراءة جزء من الملف بسبب حدود الصفحات أو النص.'));
  const remove=make('button','file-remove','إزالة');remove.type='button';remove.setAttribute('aria-label','إزالة '+d.name);remove.disabled=busy;remove.addEventListener('click',()=>{if(busy)return;const i=docs.indexOf(d);if(i>=0){docs.splice(i,1);URL.revokeObjectURL(d.url)}renderFiles();if(searchQuery)runSearch(searchQuery);else clearSelection()});
  row.append(icon,info,remove);list.append(row);
 }
 if(!docs.length)list.append(make('p','empty-note','لم تضف أي ملف بعد.'));
 $('clearFiles').disabled=busy||!docs.length;$('searchPdf').disabled=busy||!docs.some(d=>d.pages.length);
}
function blank(message,detail){const wrap=make('div','blank-results');wrap.append(make('p',null,message),make('small',null,detail));$('results').replaceChildren(wrap)}
let answerRevision=0;
function clearSelection(){answerRevision++;selection.clear();$('pdfConsent').checked=false;renderSelected()}
function runSearch(q){
 searchQuery=q.trim();clearSelection();$('answer').hidden=true;$('answer').replaceChildren();
 if(!docs.some(d=>d.pages.length)){$('searchSummary').textContent='لا توجد صفحات بنص قابل للبحث.';blank('أضف ملفًا نصيًا.','الملفات المصوّرة تحتاج OCR قبل البحث.');return}
 if(!searchQuery){$('searchSummary').textContent='اكتب موضوعًا أو عبارة.';return}
 results=searchPages(docs,searchQuery,18);$('searchSummary').textContent=results.length?'عرض '+results.length+' صفحة من أفضل التطابقات المحلية.':'لم نعثر على الصفحة المطلوبة ضمن النص المستخرج.';
 const container=$('results');container.replaceChildren();
 if(!results.length){blank('لا نتائج مطابقة.','جرّب كلمة أقصر أو المصطلح الإنجليزي الموجود في السلايد.');return}
 $('explainQuestion').value=searchQuery;
 for(const result of results){
  const doc=docs.find(d=>d.id===result.docId);if(!doc)continue;
  const card=make('article','result-card');card.dataset.resultId=result.id;const top=make('div','result-top'),badge=make('span','page-badge','صفحة '+result.page),title=make('strong','result-title',result.file);title.dir='auto';title.append(make('small',null,result.matched+' من '+result.terms+' كلمات البحث'));top.append(badge,title);if(result.rtlWarning)title.append(make('small',null,'قد يظهر ترتيب حروف النص معكوسًا بسبب ترميز الـ PDF. افتح الصفحة للتحقق.'));
  const excerpt=make('blockquote','result-excerpt',(result.leading?'… ':'')+result.text+(result.trailing?' …':''));excerpt.dir='auto';
  const actions=make('div','result-actions'),link=make('a','page-link','فتح الصفحة ↗');link.href=doc.url+'#page='+result.page;link.target='_blank';link.rel='noopener noreferrer';link.setAttribute('aria-label','فتح صفحة '+result.page+' من '+result.file);
  const label=make('label','select-snippet'),check=make('input');check.type='checkbox';check.setAttribute('aria-label','تحديد مقطع صفحة '+result.page+' من '+result.file);check.addEventListener('change',()=>{
    if(check.checked){if(selection.size>=3){check.checked=false;return}selection.set(result.id,result)}else selection.delete(result.id);$('pdfConsent').checked=false;renderSelected();
  });label.append(check,make('span',null,'اختيار للشرح'));
  actions.append(label,link);card.append(top,excerpt,actions);container.append(card);
 }
 renderSelected();
}
function renderSelected(){
 const preview=$('selectedPreview');preview.replaceChildren();preview.hidden=selection.size===0;
 [...selection.values()].forEach((r,i)=>{const card=make('div');const title=make('strong',null,'['+(i+1)+'] '+r.file+' · صفحة '+r.page);title.dir='auto';const snippet=make('p',null,r.text);snippet.dir='auto';card.append(title,snippet);preview.append(card)});
 $('selectedCount').textContent=selection.size?'المقاطع المحددة: '+selection.size+' من 3. النص أدناه هو ما سيُرسل.':'اختر حتى 3 مقاطع من نتائج البحث.';
 document.querySelectorAll('.select-snippet input').forEach(c=>{const id=c.closest('.result-card').dataset.resultId;c.checked=selection.has(id);c.disabled=explaining||(!c.checked&&selection.size>=3)});
 updateExplain();
}
function updateExplain(){ $('explainPdf').disabled=explaining||!availableAI||!selection.size||!$('pdfConsent').checked||!$('explainQuestion').value.trim();$('explainQuestion').disabled=explaining;$('pdfConsent').disabled=explaining }
async function checkStatus(){
 try{const r=await fetch('/api/assistant-status',{cache:'no-store',signal:timeoutSignal(8000)});const d=r.ok?await r.json():null;availableAI=!!d?.enabled;provider=availableAI?String(d.provider||'المساعد').slice(0,30):''}catch{availableAI=false;provider=''}
 $('aiLabel').textContent=availableAI?'الشرح الاختياري عبر '+provider+'، بناءً على المقاطع المختارة.':'المساعد غير متاح الآن. البحث المحلي يبقى متاحًا.';
 updateExplain();
}
function appendAnswerTokens(parent,text,citations){
 const re=/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\$[^$\n]+\$|\\\([^\n]+?\\\)|\[[1-3]\])/g;let from=0;
 for(const match of text.matchAll(re)){
  parent.append(document.createTextNode(text.slice(from,match.index)));const token=match[0];let node;
  if(token.startsWith('*')){const n=token.startsWith('**')?2:1;node=make(n===2?'strong':'em');node.textContent=token.slice(n,-n);}
  else if(token[0]==='['){const idx=Number(token[1])-1;node=make('span','pdf-ref',token);if(citations[idx])node.title=citations[idx].file+' · صفحة '+citations[idx].page;}
  else{node=make('span','math-inline');node.dir='ltr';const tex=token[0]==='$'?token.slice(1,-1):token.slice(2,-2);try{if(window.katex)window.katex.render(tex,node,{throwOnError:false,strict:'ignore',trust:false});else node.textContent=tex}catch{node.textContent=tex}}
  parent.append(node);from=match.index+token.length;
 }
 parent.append(document.createTextNode(text.slice(from)));
}
function renderGroundedAnswer(area,body,citations){
 const wrap=make('div','assistant-rich pdf-rich');let list=null;
 for(const line of String(body).split(/\r?\n/)){
  const clean=line.trim();if(!clean){list=null;continue;}
  if(clean.startsWith('$$')&&clean.endsWith('$$')&&clean.length>4){list=null;const block=make('div','math-display');block.dir='ltr';const tex=clean.slice(2,-2);try{if(window.katex)window.katex.render(tex,block,{displayMode:true,throwOnError:false,strict:'ignore',trust:false});else block.textContent=tex}catch{block.textContent=tex}wrap.append(block);continue;}
  const item=clean.match(/^(?:([-*•])|(\d+[.)]))\s+(.+)$/);
  if(item){const tag=item[2]?'ol':'ul';if(!list||list.tagName.toLowerCase()!==tag){list=make(tag);if(item[2])list.start=parseInt(item[2],10);wrap.append(list)}const li=make('li');appendAnswerTokens(li,item[3],citations);list.append(li);continue}
  list=null;const heading=clean.match(/^#{1,6}\s+(.+)$/);const p=make(heading?'h4':'p');p.dir='auto';appendAnswerTokens(p,heading?heading[1]:clean,citations);wrap.append(p);
 }
 area.append(wrap);
}
function showAnswer(title,body,error=false,citations=[]){
 const area=$('answer');area.hidden=false;area.classList.toggle('error',error);area.replaceChildren(make('h3',null,title));if(citations.length&&!error)renderGroundedAnswer(area,body,citations);else{const p=make('p',null,body);p.dir='auto';area.append(p);}
 if(citations.length){const note=make('p',null,'المقاطع التي أُرسلت للشرح (راجعها للتحقق من مراجع الإجابة):');note.style.marginTop='12px';area.append(note);const ol=make('ol');for(const r of citations){const li=make('li',null,r.file+' · صفحة '+r.page);li.dir='auto';ol.append(li)}area.append(ol)}
}
async function explain(){
 if(explaining||!availableAI||!selection.size||!$('pdfConsent').checked)return;
 const question=$('explainQuestion').value.trim();if(!question)return;
 const originals=[...selection.values()];const pdfContext=originals.map(({file,page,text})=>({file,page,text:text.slice(0,1000)}));
 const revision=answerRevision;explaining=true;renderSelected();showAnswer('جارٍ الشرح…','نعتمد على المقاطع التي اخترتها فقط.');
 try{
  const response=await fetch('/api/assistant',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({question,mode:'pdf',pdfConsent:true,pdfContext}),signal:timeoutSignal(45000)});
  if(!response.ok)throw Error(response.status===429?'انتهت الحصة المتاحة مؤقتًا. استمر في البحث المحلي.':'تعذّر الشرح الذكي الآن. المقاطع الأصلية ما زالت متاحة.');
  const data=await response.json();
  if(data.pdfGrounded!==true||typeof data.answer!=='string'||!data.answer.trim())throw Error('لا تتوفر خدمة الشرح المرتبط بالمقاطع بعد. تأكد من النص المحلي.');
  if(answerRevision!==revision)return;
  showAnswer('شرح من المقاطع المحددة',data.answer+(data.truncated?'\n\nقد تكون الإجابة غير مكتملة بسبب حد الاستجابة.':''),false,originals);
 }catch(e){if(answerRevision!==revision)return;showAnswer('الشرح غير متاح',e?.name==='TimeoutError'?'استغرق المساعد وقتًا طويلاً. راجع النتائج المحلية وحاول لاحقًا.':e.message||'راجع المقاطع المحلية.',true)}
 finally{explaining=false;$('pdfConsent').checked=false;renderSelected()}
}
$('pdfFiles').addEventListener('change',()=>{const files=[...$('pdfFiles').files];$('pdfFiles').value='';void addFiles(files)});
$('dropZone').addEventListener('dragover',e=>{e.preventDefault();$('dropZone').classList.add('dragover')});$('dropZone').addEventListener('dragleave',()=>$('dropZone').classList.remove('dragover'));$('dropZone').addEventListener('drop',e=>{e.preventDefault();$('dropZone').classList.remove('dragover');void addFiles(e.dataTransfer.files)});
$('remoteForm').addEventListener('submit',async e=>{
 e.preventDefault();if(busy)return;
 if(docs.length>=MAX_FILES)return feedback('وصلت للحد: 6 ملفات.',true);
 setBusy(true);let error=false,msg='';
 try{const url=validURL($('remoteUrl').value.trim());progress('جارٍ جلب الملف…',0,1);const bytes=await fetchBytes(url),name=safeTitle($('remoteTitle').value.trim()||titleFromURL(url));const doc=await indexPDF(bytes,name);docs.push(doc);msg=doc.name+': '+doc.pages.length+' صفحة بنص مقروء.';$('remoteUrl').value='';$('remoteTitle').value='';renderFiles()}
 catch(e){error=true;msg=e instanceof TypeError?'منع المصدر جلب الملف من المتصفح، أو الاتصال غير متاح. نزّل الملف وافتحه من جهازك.':e?.name==='TimeoutError'?'انتهت مهلة الجلب. نزّل الملف وافتحه من جهازك.':e.message||'تعذّر الجلب.'}
 finally{setBusy(false);feedback(msg,error);renderFiles();if(searchQuery)runSearch(searchQuery)}
});
$('clearFiles').addEventListener('click',()=>{if(busy)return;for(const d of docs)URL.revokeObjectURL(d.url);docs.length=0;renderFiles();clearSelection();searchQuery='';$('pdfQuery').value='';$('searchSummary').textContent='أضف ملفًا أولًا.';blank('أضف ملفات مساقك.','يمكنك البحث في أي ملف فيه نص قابل للاستخراج.');$('answer').hidden=true;feedback('أُزيلت الملفات من مساحة البحث.')});
$('searchForm').addEventListener('submit',e=>{e.preventDefault();if(!busy)runSearch($('pdfQuery').value)});
$('pdfConsent').addEventListener('change',updateExplain);$('explainQuestion').addEventListener('input',()=>{$('pdfConsent').checked=false;updateExplain()});
$('explainForm').addEventListener('submit',e=>{e.preventDefault();void explain()});
window.addEventListener('online',checkStatus);window.addEventListener('offline',()=>{availableAI=false;$('aiLabel').textContent='لا يوجد اتصال؛ البحث المحلي متاح.';updateExplain()});
// A library entry is read from the same-origin local IndexedDB; PDF extraction waits for student confirmation.
async function prefillLibrary(id){
 try{
  if(!id||id.length>4096)throw Error('مرجع الملف غير صالح.');
  if(!window.MasarLibrary?.get)throw Error('تعذّر فتح المكتبة المحلية. اختر الملف من جهازك.');
  const item=await window.MasarLibrary.get(id);
  if(!item?.blob||!item.offline)throw Error('الملف غير محفوظ على هذا الجهاز. اختر PDF من جهازك أو أضف رابطًا مباشرًا.');
  if(!(item.blob instanceof Blob)||item.blob.size>MAX_BYTES)throw Error('النسخة المحفوظة أكبر من الحد المسموح أو غير صالحة.');
  libraryItem=item;$('librarySourceName').textContent=safeTitle(item.title||item.name);$('librarySource').hidden=false;
  feedback('اضغط قراءة النسخة المحفوظة للبحث محليًا.');
 }catch(e){feedback(e.message||'تعذّر العثور على نسخة محلية من هذا الملف.',true)}
}
$('readLibraryPdf').addEventListener('click',async()=>{
 if(!libraryItem||busy)return;
 if(docs.length>=MAX_FILES)return feedback('وصلت للحد: 6 ملفات.',true);
 setBusy(true);let error=false,msg='';
 try{const name=safeTitle(libraryItem.title||libraryItem.name);progress('فتح النسخة المحفوظة…',0,1);const doc=await indexPDF(new Uint8Array(await libraryItem.blob.arrayBuffer()),name);docs.push(doc);msg=doc.name+': '+doc.pages.length+' صفحة بنص مقروء.';libraryItem=null;$('librarySource').hidden=true}
 catch(e){error=true;msg=e.message||'تعذّرت قراءة النسخة المحلية.'}
 finally{setBusy(false);feedback(msg,error);renderFiles();if(searchQuery)runSearch(searchQuery)}
});
// Resource links prefill only. The student must click the fetch button.
const params=new URLSearchParams(location.search);if(params.has('url'))try{const url=validURL(params.get('url'));$('remoteUrl').value=url;$('remoteTitle').value=safeTitle(params.get('title')||titleFromURL(url));$('remoteDetails').open=true;feedback('اضغط جلب الملف للبدء. لن يُجلب تلقائيًا.')}catch{feedback('الرابط المرفق غير صالح أو غير آمن.',true)}
if(params.has('libraryId')){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>void prefillLibrary(params.get('libraryId')),{once:true});else void prefillLibrary(params.get('libraryId'));}
void checkStatus();renderFiles();
