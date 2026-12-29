(() => {
'use strict';
if(!window.HTMLDialogElement||typeof HTMLDialogElement.prototype.showModal!=='function')return;
const map=new WeakMap();let active=null,queued=false;
const chevron='<svg class="picker-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const dialog=document.createElement('dialog');
dialog.className='masar-picker';dialog.id='masar-picker-dialog';dialog.setAttribute('aria-labelledby','masar-picker-title');
dialog.innerHTML='<div class="masar-picker-head"><div class="masar-picker-title" id="masar-picker-title">اختر خيارًا<span class="masar-picker-subtitle"></span></div><button type="button" class="masar-picker-close" aria-label="إغلاق القائمة">×</button></div><div class="masar-picker-searchbox"><input type="search" class="masar-picker-search" placeholder="ابحث بالاسم أو الرمز…" aria-label="بحث في القائمة"><div class="masar-picker-filters"></div></div><div class="masar-picker-count" aria-live="polite"></div><div class="masar-picker-list" role="listbox" aria-label="الخيارات"></div>';
document.body.append(dialog);
const head=dialog.querySelector('.masar-picker-title'),sub=dialog.querySelector('.masar-picker-subtitle'),searchbox=dialog.querySelector('.masar-picker-searchbox'),search=dialog.querySelector('.masar-picker-search'),filters=dialog.querySelector('.masar-picker-filters'),count=dialog.querySelector('.masar-picker-count'),list=dialog.querySelector('.masar-picker-list');
const normalize=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const compact=v=>normalize(v).replace(/ /g,'');
const codeRx=/[A-Z]{2,6}\s?\d{4}/i;
function choiceParts(option){
 const full=option.textContent.trim(),val=option.value.trim();const code=val.match(codeRx)?.[0]||full.match(codeRx)?.[0]||'';
 const label=code?full.replace(codeRx,'').replace(/^[\s·—-]+|[\s·—-]+$/g,'').trim()||full:full;
 return {label,code};
}
function titleFor(s){if(s.id==='course'||s.id==='courseSelect')return 'اختَر المساق';if(s.classList.contains('level-jump'))return 'اختَر المستوى';if(s.classList.contains('media-sort-select'))return 'ترتيب المصادر';if(s.classList.contains('media-move-select'))return 'نقل الملف إلى مجلد';return s.getAttribute('aria-label')||s.labels?.[0]?.textContent.trim()||'اختَر خيارًا'}
function sync(s,t){const selected=s.selectedOptions[0];const txt=selected?.textContent.trim()||'اختر…';const value=t.querySelector('.picker-value');if(value.textContent!==txt)value.textContent=txt;t.disabled=s.disabled;if(t.getAttribute('aria-label')!==titleFor(s)+'، '+txt)t.setAttribute('aria-label',titleFor(s)+'، '+txt);const hidden=s.style.display==='none';if(t.hidden!==hidden)t.hidden=hidden}
function enhance(s){if(s.multiple||s.size>1||s.closest('.masar-picker'))return;let t=map.get(s);if(!t){t=document.createElement('button');t.type='button';t.className=(s.className||'')+' masar-select-trigger';t.dataset.pickerFor=s.id||titleFor(s);t.innerHTML='<span class="picker-value"></span>'+chevron;t.setAttribute('aria-haspopup','dialog');t.setAttribute('aria-controls',dialog.id);t.setAttribute('aria-expanded','false');s.setAttribute('data-masar-enhanced','1');s.tabIndex=-1;s.setAttribute('aria-hidden','true');map.set(s,t);t.addEventListener('click',()=>open(s,t));s.addEventListener('change',()=>sync(s,t));s.addEventListener('input',()=>sync(s,t));}
 if(s.nextElementSibling!==t)s.after(t);sync(s,t);
}
function scan(){document.querySelectorAll('select').forEach(enhance)}
function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;scan()})}
function moveFocus(){(searchbox.hidden?list.querySelector('[aria-selected=true]:not([disabled]),button:not([disabled])'):search)?.focus({preventScroll:true})}
function opGroup(o){return o.parentElement?.tagName==='OPTGROUP'?o.parentElement.label:''}
function open(s,t){
 if(s.disabled)return;
 if(dialog.open)dialog.close();
 active={s,t,group:''};
 head.firstChild.nodeValue=titleFor(s);sub.textContent=s.options.length>8?'ابحث أو اختر المستوى ثم المساق':'اختر الخيار المناسب';
 searchbox.hidden=s.options.length<=8;search.value='';filters.replaceChildren();
 const groups=Array.from(s.querySelectorAll('optgroup')).map(g=>g.label);
 if(groups.length>1){for(const g of ['كل المستويات',...groups]){const b=document.createElement('button');b.type='button';b.className='masar-picker-group-filter';b.textContent=g;b.setAttribute('aria-pressed',g==='كل المستويات');b.onclick=()=>{active.group=g==='كل المستويات'?'':g;for(const x of filters.children)x.setAttribute('aria-pressed',x===b);render()};filters.append(b)}}
 render();t.setAttribute('aria-expanded','true');dialog.showModal();moveFocus();
}
function render(){
 if(!active)return;const {s,group}=active,q=compact(search.value);list.replaceChildren();let n=0,last=null;const frag=document.createDocumentFragment();const groups=Array.from(s.querySelectorAll('optgroup')).map(g=>g.label);
 for(const [i,o] of Array.from(s.options).entries()){let g=opGroup(o);if(group&&g!==group)continue;if(q&&!compact(o.textContent+' '+o.value+' '+g).includes(q))continue;
  if(g&&g!==last){const h=document.createElement('div');h.className='masar-picker-group';h.textContent=g;h.dataset.level=String(groups.indexOf(g)+1);h.setAttribute('aria-hidden','true');frag.append(h);last=g}
  const b=document.createElement('button');b.type='button';b.className='masar-picker-option';b.setAttribute('role','option');b.setAttribute('aria-selected',String(i===s.selectedIndex));b.disabled=o.disabled||o.parentElement?.disabled===true;
  const p=choiceParts(o);const tx=document.createElement('span');tx.className='picker-option-text';const name=document.createElement('span');name.className='picker-option-label';name.textContent=p.label;tx.append(name);
  if(p.code){const c=document.createElement('bdi');c.className='picker-option-code';c.textContent=p.code;tx.append(c)}
  const check=document.createElement('span');check.className='picker-check';check.textContent='✓';check.setAttribute('aria-hidden','true');b.append(tx,check);b.onclick=()=>{const {s,t}=active;s.selectedIndex=i;sync(s,t);dialog.close();s.dispatchEvent(new Event('input',{bubbles:true}));s.dispatchEvent(new Event('change',{bubbles:true}));schedule()};frag.append(b);n++;
 }
 count.textContent=n+' خيار متاح';if(!n){const x=document.createElement('div');x.className='masar-picker-no-results';x.textContent='ما في نتائج مطابقة. جرّب اسم المساق أو رمزه.';frag.append(x)}list.append(frag)
}
dialog.querySelector('.masar-picker-close').onclick=()=>dialog.close();
dialog.addEventListener('click',e=>{if(e.target===dialog){let r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
dialog.addEventListener('close',()=>{if(active){active.t.setAttribute('aria-expanded','false');if(active.t.isConnected&&!active.t.hidden)active.t.focus({preventScroll:true});active=null}});
search.addEventListener('input',render);
dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();dialog.close();return}if(e.key==='ArrowDown'||e.key==='ArrowUp'){let items=Array.from(list.querySelectorAll('button:not([disabled])'));if(!items.length)return;const idx=items.indexOf(document.activeElement),next=e.key==='ArrowDown'?Math.min(idx+1,items.length-1):Math.max(idx<0?items.length-1:idx-1,0);e.preventDefault();items[next].focus()}});
document.addEventListener('invalid',e=>{if(e.target instanceof HTMLSelectElement&&map.has(e.target)){e.preventDefault();open(e.target,map.get(e.target))}},true);
document.addEventListener('click',e=>{const l=e.target.closest('label[for]');if(!l)return;const s=document.getElementById(l.htmlFor);if(s&&map.has(s)){e.preventDefault();open(s,map.get(s))}},true);
new MutationObserver(records=>{if(records.some(r=>!dialog.contains(r.target)&&!r.target.closest?.('.masar-select-trigger')))schedule()}).observe(document.body,{childList:true,subtree:true});
window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule,{passive:true});window.addEventListener('pageshow',schedule);
scan();
})();
