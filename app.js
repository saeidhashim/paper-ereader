'use strict';
const app = document.getElementById('app');
const status = document.getElementById('status');
const failures = new Map();
let lastCatalogCheck = 0;
const root = new URL('./', location.href);
const svgns = 'http://www.w3.org/2000/svg';
const marks = {
  book:'M12.2 6.4 C9.3 4.4 6.5 4 2.9 5.1 L2.7 18.3 C6.5 17.3 9.4 18 12 19.8 C14.7 17.9 17.8 17.3 21.2 18.5 L21.4 5.2 C17.9 4.1 15 4.4 12.2 6.4 Z M12.2 6.7 L12 19.1',
  check:'M4.6 11.7 L9.6 16.2 Q14.3 10.1 19 6.2',
  down:'M12.1 3.7 Q11.6 8.4 12 15.1 M7.9 11.3 L12 15.6 Q14.4 13 16 11.2 M4.3 15.9 L4 19.7 Q11.2 20.2 19.9 19.8 L19.7 15.5',
  back:'M19.8 12.3 Q12.1 11.8 4.3 12.1 M10.3 6.9 Q7 9.9 4.2 12.2 L10 17.5',
};
let catalog = [];
let saved = new Map();
let saving = new Set();
let storageReady = false;
let shellReady = false;
let connection = null;
let libraryFailed = false;
let renderVersion = 0;
let cachedOpen = null; // This session's currently open article, not an offline download.
let libraryLoaded = false;
let sharedRefresh = null;

function node(tag, cls='', content=null) {
  const element = document.createElement(tag);
  if (cls) element.className = cls;
  if (content !== null) element.textContent = content;
  return element;
}
function drawn(cls, view, path, aspect='xMidYMid meet') {
  const svg = document.createElementNS(svgns, 'svg');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('viewBox', view);
  svg.setAttribute('preserveAspectRatio', aspect);
  const p = document.createElementNS(svgns, 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}
function icon(name) { return drawn(`ink-mark ${name}`, '0 0 24 24', marks[name]); }
function rule(quiet=false) { return drawn(`stroke${quiet?' quiet':''}`, '0 0 320 6', 'M1 3.5 Q18 2.4 43 3.1 T98 3.4 Q126 3.8 158 2.8 Q178 2.4 205 3.2 T256 3.2 Q282 2.8 319 3.5', 'none'); }
function sketch() { return drawn('outline', '0 0 144 48', 'M10 2.9 Q42 1.5 70 2.7 Q104 3.4 132 2.2 Q141 3.2 141.7 10 L142 35.5 Q141.4 43.6 135.2 44.7 Q98 45.9 73 45.2 Q34 44.6 9.9 45.7 Q2 45.3 2.5 38 L2 12.5 Q1.9 5.1 10 2.9 Z', 'none'); }
function savedNote() { const label=node('span','saved-note'); label.append(icon('check'),'Saved offline'); return label; }
function h1(text) { const title=node('h1','route-heading',text); title.tabIndex=-1; return title; }
function readyNotice() {
  if (!isSecureContext) return 'Open the HTTPS site to install or save articles offline.';
  if (!storageReady) return 'Offline storage is unavailable here. Try opening the reader in Chrome outside private browsing.';
  if (!shellReady) return 'Offline reading is not ready yet. Open or reload the library on Wi-Fi to set it up.';
  if (libraryFailed) return saved.size ? 'Could not refresh the reading list. Saved articles are still on this phone.' : 'Could not refresh the reading list. Reconnect to Wi-Fi and try again.';
  return '';
}
function link(href,cls,text) { const a=node('a',cls,text);a.href=href;return a; }
function articleHref(id) { return `#read/${id}`; }
function saveButton(id, compactTitle='') {
  const button=node('button',compactTitle?'download-button':'sketch');
  button.type='button';
  button.dataset.save=id;
  if (compactTitle) {
    button.setAttribute('aria-label', `${saving.has(id) ? 'Saving' : 'Save offline:'} ${compactTitle}`);
    button.append(saving.has(id)?'…':icon('down'));
  } else {
    button.append(sketch(),icon('down'),saving.has(id)?'Saving…':'Save offline');
  }
  button.disabled=saving.has(id)||!storageReady||!shellReady||!navigator.onLine;
  button.addEventListener('click', () => saveArticle(id));
  return button;
}
function finish(view, focus=false) {
  app.replaceChildren(view);
  if (focus) { window.scrollTo(0,0); app.querySelector('h1')?.focus({preventScroll:true}); }
}
function articleList(cls, label, scrollable) {
  const list=node('ul',`article-list ${cls}`);
  list.setAttribute('aria-labelledby',label);
  if (scrollable) list.tabIndex=0;
  return list;
}
function renderLibrary(focus) {
  const oldSaved=app.querySelector('.saved-list');
  const oldReading=app.querySelector('.reading-list');
  const savedScroll=oldSaved?.scrollTop||0;
  const readingScroll=oldReading?.scrollTop||0;
  const focused=document.activeElement;
  const focusedList=[oldSaved,oldReading].find(list=>list?.contains(focused));
  const focusedId=focused?.dataset?.save||focused?.dataset?.article;
  const wasDownload=!!focused?.dataset?.save;
  const view=document.createDocumentFragment();
  const head=node('header','library-head');head.append(h1('Library'),icon('book'));view.append(head,rule());
  const savedSection=node('section','saved');
  const savedTitle=node('h2','','On this phone');savedTitle.id='saved-heading';savedSection.setAttribute('aria-labelledby',savedTitle.id);savedSection.append(savedTitle);
  const local=[...saved.values()].reverse();
  const savedList=articleList('saved-list',savedTitle.id,local.length>3);
  for (const article of local) {
    const row=node('li','library-row');const anchor=link(articleHref(article.id),'article-link');
    anchor.dataset.article=article.id;anchor.append(node('span','',article.title));row.append(anchor);savedList.append(row);
  }
  if (local.length) savedSection.append(savedList);
  else savedSection.append(node('p','empty','No saved articles yet.'));
  view.append(savedSection,rule(true));
  const reading=node('section','reading');const title=node('h2','','Reading list');title.id='reading-heading';reading.setAttribute('aria-labelledby',title.id);reading.append(title);
  const offline = !navigator.onLine || (libraryFailed && !catalog.length);
  const entries = offline ? [] : catalog.filter(entry => !saved.has(entry.id));
  const readingList=articleList('reading-list',title.id,entries.length>5);
  let downloadError='';
  for (const entry of entries) {
    const row=node('li','library-row');const anchor=link(articleHref(entry.id),'article-link');
    anchor.dataset.article=entry.id;anchor.append(node('span','',entry.title));
    row.append(anchor,saveButton(entry.id,entry.title));readingList.append(row);
    if (failures.has(entry.id)) downloadError=failures.get(entry.id);
  }
  if (entries.length) reading.append(readingList);
  else reading.append(node('p','empty', offline ? 'Connect to Wi-Fi to see and save more articles.' : libraryLoaded ? 'No new articles to save.' : 'Checking for articles…'));
  if (downloadError) reading.append(node('p','notice',downloadError));
  view.append(reading);
  const warning=readyNotice();if (warning) view.append(node('p','notice',warning));
  document.title='Library | E-reader';finish(view,focus);
  if (!focus) {
    savedList.scrollTop=savedScroll;readingList.scrollTop=readingScroll;
    if (focusedList) {
      const targetList=focusedList===oldSaved?savedList:readingList;
      const target=focusedId && (wasDownload ? targetList.querySelector(`[data-save="${focusedId}"]:enabled`) : null)
        || focusedId && targetList.querySelector(`[data-article="${focusedId}"]`)
        || targetList.querySelector('.article-link') || targetList;
      if (target.isConnected) target.focus({preventScroll:true});
    }
  }
}
function readerFrame(article, focus, failure='') {
  const view=document.createDocumentFragment();const nav=node('nav','reader-nav');nav.setAttribute('aria-label','Reader');
  const back=link('#','back-link');back.append(icon('back'),'Library');nav.append(back);
  if (article && saved.has(article.id)) nav.append(savedNote());
  view.append(nav,rule());
  const body=node('article','reader'); const header=node('header');
  if (!article) {
    header.append(h1(failure ? 'Article unavailable' : 'Opening article…'));
    body.append(header); if (failure) body.append(node('p','reader-note',failure));
  } else {
    const info=`${article.topic} · ${article.minutes} min read`;
    header.append(node('p','topic',info),h1(article.title));body.append(header);
    if (!saved.has(article.id)) {
      const action=node('div','reader-action');action.append(saveButton(article.id));const warning=readyNotice();if (warning) action.append(node('p','notice',warning));if (failures.has(article.id)) action.append(node('p','notice',failures.get(article.id)));body.append(action);
    }
    for (const block of article.blocks) body.append(node(block.type,'',block.text));
    if (article.source) {
      const source=node('p','source-note');const a=link(article.source.url,'',article.source.label);a.rel='noreferrer noopener';a.target='_blank';source.append('Source: ',a);body.append(source);
    }
  }
  view.append(body);document.title=article ? `${article.title} | E-reader` : 'Reader | E-reader';finish(view,focus);
}
function routedArticle() { return /^#read\/([a-z0-9-]{1,80})$/.exec(location.hash)?.[1]; }
async function render(focus=false) {
  const version=++renderVersion;
  const id=routedArticle();
  if (!id) return renderLibrary(focus);
  const offlineCopy=saved.get(id);
  if (offlineCopy) return readerFrame(offlineCopy,focus);
  if (cachedOpen?.id===id) return readerFrame(cachedOpen,focus);
  readerFrame(null,false);
  try {
    const article=await fetchArticle(id);
    if (renderVersion!==version) return;
    cachedOpen=article;readerFrame(article,focus);
  } catch {
    if (renderVersion===version) readerFrame(null,focus,'This article is not saved on this phone. Reconnect to Wi-Fi to open it.');
  }
}
function entryOk(e) { return !!e && /^[a-z0-9-]{1,80}$/.test(e.id) && typeof e.id==='string' && typeof e.title==='string' && e.title.length>0 && e.title.length<=250 && typeof e.topic==='string' && e.topic.length>0 && e.topic.length<=100 && Number.isInteger(e.minutes) && e.minutes>0; }
function sourceClean(source) {
  if (!source || typeof source.label!=='string' || !source.label.trim() || typeof source.url!=='string') return undefined;
  try { const url = new URL(source.url);return url.protocol==='https:' && !url.username && !url.password ? {label:source.label,url:url.href} : undefined; } catch { return undefined; }
}
function articleClean(e, id) {
  if (!entryOk(e) || e.id!==id || !Array.isArray(e.blocks) || e.blocks.length===0 || e.blocks.length>500 || !e.blocks.every(x=>x && ['p','h2'].includes(x.type) && typeof x.text==='string' && x.text.trim() && x.text.length<=20000)) throw new Error('Invalid article');
  return {id:e.id,title:e.title,topic:e.topic,minutes:e.minutes,blocks:e.blocks.map(({type,text})=>({type,text})),source:sourceClean(e.source)};
}
async function json(path) {
  const abort=new AbortController();
  const timeout=setTimeout(()=>abort.abort(),10000);
  try {
    const response=await fetch(new URL(path,root),{cache:'no-store',redirect:'error',signal:abort.signal});
    if (!response.ok) throw new Error('Request failed');
    return await response.json();
  } finally { clearTimeout(timeout); }
}
async function fetchArticle(id) { if (!navigator.onLine) throw new Error('Offline');return articleClean(await json(`${id}.json`),id); }
function dbOpen() {
  return new Promise((resolve,reject) => {
    const request=indexedDB.open(`ereader:${root.pathname}`,1);
    request.onupgradeneeded=() => { request.result.createObjectStore('saved',{keyPath:'id'}); };
    request.onsuccess=() => resolve(request.result);
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Offline storage upgrade blocked'));
  });
}
function dbOp(mode,action) {
  return new Promise((resolve,reject) => {
    if (!connection) return reject(new Error('Offline storage not ready'));
    const tx=connection.transaction('saved',mode);const request=action(tx.objectStore('saved'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error || new Error('Offline storage transaction aborted'));
    tx.onerror=()=>reject(tx.error || request.error);
  });
}
async function saveArticle(id) {
  if (saved.has(id)||saving.has(id)||!shellReady||!storageReady) return;
  saving.add(id);failures.delete(id);status.textContent='';void render();
  try {
    const article=await fetchArticle(id);
    await dbOp('readwrite',store=>store.put(article));
    saved.set(id,article);
    status.textContent='Article saved on this phone.';
    navigator.storage?.persist?.().catch(()=>{});
  } catch (error) {
    const message=error?.name==='QuotaExceededError' ? 'Not saved. This phone is out of space for the reader.' : 'Not saved. Check your Wi-Fi and try again.';
    failures.set(id,message);status.textContent=message;
  } finally { saving.delete(id);void render(); }
}
function refreshCatalog() {
  if (sharedRefresh) return sharedRefresh;
  lastCatalogCheck=Date.now();
  sharedRefresh=(async()=>{
    try { const entries=await json('library.json');if (!Array.isArray(entries)||!entries.every(entryOk)||new Set(entries.map(e=>e.id)).size!==entries.length) throw new Error('Invalid library');catalog=entries;libraryFailed=false; }
    catch { libraryFailed=true; }
    finally { libraryLoaded=true;sharedRefresh=null; if (!routedArticle()) void render(); }
  })();
  return sharedRefresh;
}
function installSetup() {
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  navigator.serviceWorker.register('sw.js',{scope:'./'}).then(async ()=>{
    await navigator.serviceWorker.ready;shellReady=true;void render();
  }).catch(()=>{ shellReady=false;void render(); });
}
addEventListener('hashchange',()=>{status.textContent='';cachedOpen=null;void render(true);});
addEventListener('offline',()=>void render());
addEventListener('online',()=>{void render();void refreshCatalog();});
document.addEventListener('visibilitychange',()=>{if (document.visibilityState==='visible' && navigator.onLine && Date.now()-lastCatalogCheck>15000) void refreshCatalog();});
(async()=>{
  try { connection=await dbOpen();const all=await dbOp('readonly',store=>store.getAll());saved=new Map(all.map(article=>[article.id,articleClean(article,article.id)]));storageReady=true; }
  catch { storageReady=false; }
  void render();
  installSetup();
  if (navigator.onLine) void refreshCatalog();else libraryLoaded=true;
})();
