(() => {
  const paths={
    library:'<path d="M4 4h12a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3zm0 12h15M8 8h7M8 11h4"/>',
    planner:'<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M8 3v5M16 3v5M4 10h16m-12 5 2 2 4-4"/>',
    pdf:'<path d="M6 3h8l4 4v6M6 3v18h7m1-18v5h5"/><circle cx="16.5" cy="16.5" r="3.5"/><path d="m19 19 2.5 2.5"/>',
    radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="m12 12 7-7"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>',
    more:'<path d="M12 5v14M5 12h14"/><rect x="3" y="3" width="18" height="18" rx="5"/>'
  };
  const icon=k=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.innerHTML=paths[k];return s};
  const tools=[
    ['library.html','library','مكتبتي أوفلاين','احفظ الملفات بدون نت'],
    ['planner.html','planner','خطة الامتحانات','رتّب أيام المراجعة'],
    ['pdf-study.html','pdf','اسأل عن PDF','ابحث داخل الصفحات'],
    ['radar.html','radar','رادار مسار','تابع الجديد']
  ];
  function toolkit(compact=false){
    const box=document.createElement('section');box.className='study-toolkit'+(compact?' assistant-study-toolkit':'');box.setAttribute('aria-label','أدوات الدراسة');
    const h=document.createElement('h2');h.className='study-toolkit-title';h.append('أدواتك للدراسة');const note=document.createElement('small');note.textContent='مجانية · على جهازك';h.append(note);box.append(h);
    const links=document.createElement('div');links.className='study-toolkit-links';
    for(const [href,key,title,sub] of tools){const a=document.createElement('a');a.href=href;a.className='study-toolkit-link';a.append(icon(key));const label=document.createElement('span'),b=document.createElement('b'),s=document.createElement('small');b.textContent=title;s.textContent=sub;label.append(b,s);a.append(label);links.append(a);}
    box.append(links);return box;
  }
  const hero=document.querySelector('.hero');const conversation=document.querySelector('.conversation');if(hero)hero.append(toolkit());else if(conversation)conversation.prepend(toolkit(true));
  function targetLink(page,url,title){const u=new URL(page,location.href);u.searchParams.set('url',url);u.searchParams.set('title',title);return u.href}
  function validURL(v){try{const url=new URL(v,location.href);if(url.protocol==='https:'||(url.protocol==='http:'&&url.origin===location.origin))return url.href}catch{}return null}
  function menu(url,title,mayPDF){
    const d=document.createElement('details');d.className='study-file-menu';const s=document.createElement('summary');s.title='خيارات الدراسة';s.setAttribute('aria-label','خيارات دراسة '+title);s.append(icon('more'));d.append(s);
    const pop=document.createElement('div');for(const [page,key,label] of [['library.html','library','احفظ في مكتبتي'],...(mayPDF?[['pdf-study.html','pdf','اسأل عن هذا الملف']]:[])]){const a=document.createElement('a');a.href=targetLink(page,url,title);a.append(icon(key),document.createTextNode(label));pop.append(a)}d.append(pop);
    d.addEventListener('toggle',()=>{if(d.open)document.querySelectorAll('.study-file-menu[open]').forEach(other=>{if(other!==d)other.open=false})});d.addEventListener('click',e=>e.stopPropagation());return d;
  }
  function attach(){
    for(const row of document.querySelectorAll('.file-item:not([data-study-ready])')){
      const a=row.querySelector('a.file-name');const href=a&&validURL(a.getAttribute('href'));if(!href)continue;const name=(a.querySelector('.filename-base')?.textContent||a.textContent).trim()+(a.querySelector('.filename-ext')?.textContent?' '+a.querySelector('.filename-ext').textContent.trim():'');
      row.dataset.studyReady='1';row.append(menu(href,name,/\.pdf(?:[?#]|$)/i.test(href)||/\bPDF\b/i.test(name)));
    }
    for(const card of document.querySelectorAll('.media-card:not([data-study-ready])')){
      const a=card.querySelector('.media-open-link'),foot=card.querySelector('.media-footer-actions');const href=a&&validURL(a.getAttribute('href'));if(!href||!foot)continue;
      const title=card.querySelector('.media-title')?.getAttribute('title')||card.querySelector('.media-title')?.textContent?.trim()||'مصدر دراسي';
      card.dataset.studyReady='1';foot.append(menu(href,title,/\.pdf(?:[?#]|$)/i.test(href)||/\bPDF\b/i.test(title)||card.querySelector('.media-type-badge')?.textContent?.includes('PDF')));
    }
    const bar=document.querySelector('.rv-topbar'),link=document.getElementById('rvExternal'),heading=document.getElementById('rvTitle');
    if(bar&&link&&heading&&document.querySelector('.res-viewer.open')){
      const href=validURL(link.href),title=heading.textContent.trim();if(href&&title&&bar.dataset.studyUrl!==href){
        bar.querySelector('.study-file-menu')?.remove();bar.append(menu(href,title,true));bar.dataset.studyUrl=href;
      }
    }
  }
  attach();let queued=false;const mo=new MutationObserver(()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;attach()})});
  const course=document.getElementById('cpBody');if(course)mo.observe(course,{childList:true,subtree:true});
  const viewer=document.querySelector('.res-viewer');if(viewer)mo.observe(viewer,{attributes:true,attributeFilter:['class','href'],childList:true,subtree:true});
  document.addEventListener('click',e=>{if(!e.target.closest('.study-file-menu'))document.querySelectorAll('.study-file-menu[open]').forEach(d=>d.open=false)});
  document.addEventListener('keydown',e=>{if(e.key==='Escape')document.querySelectorAll('.study-file-menu[open]').forEach(d=>{d.open=false;d.querySelector('summary')?.focus()})});
})();
