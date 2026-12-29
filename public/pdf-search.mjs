/* Search extracted text only; no inferred page IDs or model calls. */
const STOP=new Set('a an the and is are be was were to for of from by on in at it this that these those how what explain about please can i you with me show ما ماذا كيف هل لماذا اشرح لي عن في من على الى إلى مع هو هي هل هذا هذه ذلك اريد أريد شرح فضلا الفرق بين ما هي كل عند'.split(' '));
export const normalizeText=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x660)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x6f0)).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function queryTerms(q){const normalized=normalizeText(q);const all=normalized.split(/\s+/).filter(Boolean);const meaningful=all.filter(t=>!STOP.has(t));return [...new Set(meaningful.length?meaningful:all)].slice(0,14)}
const stem=t=>/^[\u0600-\u06ff]{5,}$/.test(t)?t.replace(/^(?:وال|فال|بال|كال|لل|ال)/,'').replace(/(?:ات|ون|ين)$/,''):t;
function matchWords(words,terms){
 let distinct=0,hits=0,reversed=0;
 for(const t of terms){
  const target=stem(t);let normalCount=0,reverseCount=0;
  for(const w of words){
   if(w===t || (target.length>=3 && stem(w)===target))normalCount++;
   else if(/^[\u0600-\u06ff]{3,}$/.test(w)&&/^[\u0600-\u06ff]{3,}$/.test(t)){
    const alt=[...w].reverse().join('');
    if(alt===t||(target.length>=3&&stem(alt)===target))reverseCount++;
   }
  }
  if(normalCount||reverseCount){distinct++;hits+=Math.min(normalCount+reverseCount,4);if(!normalCount&&reverseCount)reversed++}
 }
 return {distinct,hits,reversed};
}
export function searchPages(documents,query,limit=18){
 const terms=queryTerms(query);if(!terms.length)return [];
 const phrase=terms.join(' ');const results=[];
 for(const doc of documents) for(const page of doc.pages||[]){
  if(!page.text?.trim())continue;
  const rawWords=page.text.split(/\s+/).filter(Boolean);
  const norm=normalizeText(page.text);
  const words=norm.split(' ');
  const hit=matchWords(words,terms);if(!hit.distinct)continue;
  let best=null;
  // Find a short actual contiguous excerpt containing the most query terms.
  // Window boundaries follow words and overlap so terms near a boundary remain visible.
  for(let start=0;start<rawWords.length;start+=65){
   const raw=rawWords.slice(start,start+125).join(' ');
   const chunk=raw.slice(0,1000);
   const n=normalizeText(chunk);const chunkWords=n.split(' ');const m=matchWords(chunkWords,terms);
   const value=(m.distinct*20+m.hits*2)+(phrase.includes(' ')&&n.includes(phrase)?12:0);
   if(!best||value>best.value)best={text:chunk.trim(),value,leading:start>0,trailing:start+125<rawWords.length||raw.length>1000,matched:m.distinct,reversed:m.reversed};
   if(start+125>=rawWords.length)break;
  }
  if(!best?.text||!best.matched)continue;
  const score=hit.distinct*50+hit.hits*2+(phrase.includes(' ')&&norm.includes(phrase)?25:0)+best.value;
  results.push({id:doc.id+':'+page.number,docId:doc.id,file:doc.name,page:page.number,text:best.text,leading:best.leading,trailing:best.trailing,matched:hit.distinct,terms:terms.length,score,rtlWarning:!!best.reversed});
 }
 return results.sort((a,b)=>b.score-a.score||a.page-b.page||a.file.localeCompare(b.file)).slice(0,limit);
}
