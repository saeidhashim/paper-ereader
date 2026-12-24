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
  remove:'M12 3.6 C16.9 3.5 20.3 7.3 20.3 12 C20.3 16.6 16.5 20.4 11.7 20.4 C7 20.4 3.6 16.6 3.6 12 C3.6 7.5 7.4 3.7 12 3.6 Z M8.4 12 L15.6 12',
  sun:'M12 7.5 A4.5 4.5 0 1 1 12 16.5 A4.5 4.5 0 1 1 12 7.5 Z M12 2.7 V4.7 M12 19.3 V21.3 M2.7 12 H4.7 M19.3 12 H21.3 M5.4 5.4 L6.8 6.8 M17.2 17.2 L18.6 18.6 M5.4 18.6 L6.8 17.2 M17.2 6.8 L18.6 5.4',
  moon:'M19.9 15.2 A8.7 8.7 0 0 1 8.9 4.2 A8.7 8.7 0 1 0 19.9 15.2 Z',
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
let libraryScroll = 0;
let savedScroll = 0;
let lastScreen = '';
let removal = null;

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
const themeButton=document.getElementById('theme-button');
function labelThemeButton(current) {
  const light=current!=='light';
  themeButton.replaceChildren(icon(light?'sun':'moon'),light?'Light':'Dark');
  themeButton.setAttribute('aria-label',light?'Switch to light mode':'Switch to dark mode');
}
labelThemeButton(document.documentElement.dataset.theme);
if (typeof applyReaderTheme==='function') {
  document.getElementById('theme-bar').hidden=false;
  themeButton.addEventListener('click',()=>{
    const next=applyReaderTheme(document.documentElement.dataset.theme==='light'?'dark':'light');
    labelThemeButton(next);
    try { localStorage.setItem(themeKey,next); } catch {}
  });
  addEventListener('storage',event=>{ if (event.key===themeKey) labelThemeButton(applyReaderTheme(event.newValue)); });
}
function rule() { return drawn('stroke', '0 0 320 6', 'M1 3.5 Q18 2.4 43 3.1 T98 3.4 Q126 3.8 158 2.8 Q178 2.4 205 3.2 T256 3.2 Q282 2.8 319 3.5', 'none'); }
function sketch() { return drawn('outline', '0 0 144 48', 'M10 2.9 Q42 1.5 70 2.7 Q104 3.4 132 2.2 Q141 3.2 141.7 10 L142 35.5 Q141.4 43.6 135.2 44.7 Q98 45.9 73 45.2 Q34 44.6 9.9 45.7 Q2 45.3 2.5 38 L2 12.5 Q1.9 5.1 10 2.9 Z', 'none'); }
function savedNote() { const label=node('span','saved-note'); label.append(icon('check'),'Saved offline'); return label; }
function h1(text) { const title=node('h1','route-heading',text); title.tabIndex=-1; return title; }
function readyNotice(showCatalogWarnings=true) {
  if (!isSecureContext) return 'Open the HTTPS site to install or save articles offline.';
  if (!storageReady) return 'Offline storage is unavailable here. Try opening the reader in Chrome outside private browsing.';
  if (!shellReady) return 'Offline reading is not ready yet. Open or reload the library on Wi-Fi to set it up.';
  if (showCatalogWarnings && navigator.onLine && libraryFailed) return catalog.length ? 'Could not refresh the Library. Showing its last loaded list.' : 'Reconnect to Wi-Fi and try again.';
  return '';
}
function link(href,cls,text) { const a=node('a',cls,text);a.href=href;return a; }
function isLibrary() { return location.hash==='#library'; }
function routeLink(hash, cls, text=null, back=false) {
  const a=link(hash || '#',cls,text);
  a.addEventListener('click',event=>{
    if (event.button!==0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (location.hash===hash) return;
    if (back && history.state?.readerFrom===hash) history.back();
    else {
      if (back) history.replaceState(null,'',hash || `${location.pathname}${location.search}`);
      else history.pushState({readerFrom:location.hash},'',hash);
      routeChanged();
    }
  });
  return a;
}
function articleHref(id, library=false) { return `${library?'#library/read/':'#read/'}${id}`; }
function readTime(minutes) {
  const time=node('span','read-time',`${minutes}m`);
  time.setAttribute('aria-label',`${minutes} ${minutes===1?'minute':'minutes'}`);
  return time;
}
function saveButton(id, compactTitle='', update=false) {
  const button=node('button',compactTitle?'row-button':'sketch');
  button.type='button';
  button.dataset.focus=`save-${id}`;
  if (compactTitle) {
    button.setAttribute('aria-label', `${saving.has(id) ? 'Saving' : 'Save offline:'} ${compactTitle}`);
    button.append(saving.has(id)?'…':icon('down'));
  } else {
    button.append(sketch(),icon('down'),saving.has(id)?'Saving…':update?'Update download':'Save offline');
  }
  button.disabled=saving.has(id)||!storageReady||!shellReady||!navigator.onLine;
  button.addEventListener('click', () => saveArticle(id,update));
  return button;
}
function finish(view, screen, focus=false) {
  if (lastScreen==='saved') savedScroll=window.scrollY;
  if (lastScreen==='library') libraryScroll=window.scrollY;
  const active=document.activeElement;
  const focusKey=app.contains(active) && active.dataset.focus;
  app.replaceChildren(view);
  lastScreen=screen;
  if (screen==='library') window.scrollTo(0,libraryScroll);
  else if (screen==='saved') window.scrollTo(0,savedScroll);
  else if (focus) window.scrollTo(0,0);
  if (focus) app.querySelector('h1')?.focus({preventScroll:true});
  else if (focusKey) {
    const target=[...app.querySelectorAll('[data-focus]')].find(item=>item.dataset.focus===focusKey && !item.disabled)
      || [...app.querySelectorAll('[data-focus]')].find(item=>item.dataset.focus===focusKey.replace(/^save-/,'article-'));
    (target || app.querySelector('h1'))?.focus({preventScroll:true});
  }
}
function articleList(cls, label) {
  const list=node('ul',`article-list ${cls}`);
  list.setAttribute('aria-labelledby',label);
  return list;
}
function rowLink(article,library=false) {
  const a=routeLink(articleHref(article.id,library),'article-link');
  a.append(node('span','',article.title));
  a.dataset.focus=`article-${article.id}`;
  return a;
}
function removeButton(article) {
  const button=node('button','row-button remove-button');
  button.type='button';
  button.dataset.focus=`remove-${article.id}`;
  button.setAttribute('aria-label',`Remove saved copy of ${article.title}`);
  button.append(icon('remove'));
  button.addEventListener('click',()=>confirmRemoval(article));
  return button;
}
function renderSaved(focus) {
  const view=document.createDocumentFragment();
  const head=node('header','library-head saved-head');
  const title=h1('On this phone');title.id='saved-heading';
  const browse=routeLink('#library','library-link');browse.dataset.focus='library';browse.append(icon('book'),'Library');
  head.append(title,browse);view.append(head,rule());
  const local=[...saved.values()].reverse();
  if (local.length) {
    const list=articleList('saved-list',title.id);
    for (const article of local) {
      const row=node('li','saved-row');row.append(rowLink(article),readTime(article.minutes),removeButton(article));list.append(row);
    }
    view.append(list);
  } else {
    view.append(node('p','empty',storageReady ? 'No saved articles yet. Open the Library to find something to read.' : 'No saved articles available.'));
  }
  const warning=readyNotice(false);if (warning) view.append(node('p','notice',warning));
  document.title='On this phone | E-reader';finish(view,'saved',focus);
}
function renderLibrary(focus) {
  const view=document.createDocumentFragment();
  const back=routeLink('','back-link',null,true);back.dataset.focus='saved';back.append(icon('back'),'On this phone');view.append(back);
  const head=node('header','library-head');const title=h1('Library');title.id='library-heading';head.append(title,icon('book'));view.append(head,rule());
  view.append(node('p','library-intro',navigator.onLine ? 'Find something to read. Tap the download icon to keep it offline.' : 'You’re offline. Only downloaded articles will open.'));
  if (catalog.length) {
    const list=articleList('catalog-list',title.id);
    for (const entry of catalog) {
      const row=node('li','catalog-row');
      const info=node('div','catalog-info');
      const top=node('div','catalog-title');top.append(rowLink(entry,true),readTime(entry.minutes));info.append(top);
      const description=descriptionClean(entry.description);
      if (description) info.append(node('p','description',description));
      if (failures.has(entry.id)) info.append(node('p','notice',failures.get(entry.id)));
      const check=node('span','row-state');
      if (saved.has(entry.id)) { check.title='Saved offline';check.setAttribute('role','img');check.setAttribute('aria-label','Saved offline');check.append(icon('check')); }
      row.append(info,saved.has(entry.id)?check:saveButton(entry.id,entry.title));list.append(row);
    }
    view.append(list);
  } else {
    const message=!navigator.onLine ? 'Connect to Wi-Fi to load the Library. Your downloads are still on this phone.' : libraryLoaded ? (libraryFailed?'The Library could not load.':'No articles in the Library yet.') : 'Checking for articles…';
    view.append(node('p','empty',message));
  }
  const warning=readyNotice();if (warning) view.append(node('p','notice',warning));
  document.title='Library | E-reader';finish(view,'library',focus);
}
const removeDialog=document.getElementById('remove-dialog');
const removeMessage=document.getElementById('remove-message');
const removeError=document.getElementById('remove-error');
const removeCancel=document.getElementById('remove-cancel');
const removeConfirm=document.getElementById('remove-confirm');
function confirmRemoval(article) {
  if (removal || !saved.has(article.id) || !storageReady) return;
  removal={article,busy:false};
  removeMessage.textContent=`“${article.title}” will no longer be available offline. You can download it again from the Library.`;
  removeError.textContent='';
  removeDialog.showModal();
}
removeCancel.addEventListener('click',()=>removeDialog.close());
removeDialog.addEventListener('cancel',event=>{if (removal?.busy) event.preventDefault();});
removeDialog.addEventListener('close',()=>{
  if (removeDialog.open) return;
  const id=removal?.article.id;removal=null;
  if (id && !location.hash && !app.contains(document.activeElement)) {
    const original=app.querySelector(`[data-focus="remove-${id}"]`);
    (original || app.querySelector('.saved-list .article-link') || app.querySelector('.library-link'))?.focus({preventScroll:true});
  }
});
removeConfirm.addEventListener('click',async()=>{
  if (!removal || removal.busy) return;
  const current=removal;
  current.busy=true;removeCancel.disabled=true;removeConfirm.disabled=true;
  const id=current.article.id;
  try {
    await dbOp('readwrite',store=>store.delete(id));
    saved.delete(id);failures.delete(id);
    if (cachedOpen?.id===id) cachedOpen=null;
    removeDialog.close();
    status.textContent='Download removed from this phone.';
    void render();
  } catch {
    removeError.textContent='Could not remove the download. It is still saved on this phone.';
  } finally {
    current.busy=false;removeCancel.disabled=false;removeConfirm.disabled=false;
    if (removeDialog.open) removeConfirm.focus();
  }
});
function sameArticle(a,b) {
  return a.title===b.title && a.topic===b.topic && a.minutes===b.minutes && JSON.stringify(a.blocks)===JSON.stringify(b.blocks) && JSON.stringify(a.sources)===JSON.stringify(b.sources);
}
function readerFrame(article, focus, failure='') {
  const view=document.createDocumentFragment();const nav=node('nav','reader-nav');nav.setAttribute('aria-label','Reader');
  const fromLibrary=location.hash.startsWith('#library/');
  const back=routeLink(fromLibrary?'#library':'','back-link',null,true);
  back.append(icon('back'),fromLibrary?'Library':'On this phone');nav.append(back);
  const local=article && saved.get(article.id);
  const update=!!local && !sameArticle(local,article);
  if (local && !update) nav.append(savedNote());
  view.append(nav,rule());
  const body=node('article','reader'); const header=node('header');
  if (!article) {
    header.append(h1(failure ? 'Article unavailable' : 'Opening article…'));
    body.append(header); if (failure) body.append(node('p','reader-note',failure));
  } else {
    const info=`${article.topic} · ${article.minutes}m`;
    header.append(node('p','topic',info),h1(article.title));body.append(header);
    if (!local || update) {
      const action=node('div','reader-action');action.append(saveButton(article.id,'',update));
      if (update) action.append(node('p','notice','You’re reading the new version. The older copy is still saved on this phone.'));
      const warning=readyNotice(false);if (warning) action.append(node('p','notice',warning));
      if (failures.has(article.id)) action.append(node('p','notice',failures.get(article.id)));
      body.append(action);
    }
    for (const block of article.blocks) body.append(node(block.type,'',block.text));
    if (article.sources.length) {
      const source=node('footer','source-note');
      const label=node('p','source-label',article.sources.length===1?'Source':'Sources');source.append(label);
      const list=node('ul');label.id='sources-heading';list.setAttribute('aria-labelledby',label.id);
      for (const item of article.sources) {
        const row=node('li');const a=link(item.url,'',item.label);a.rel='noreferrer noopener';a.target='_blank';row.append(a);list.append(row);
      }
      source.append(list);body.append(source);
    }
  }
  view.append(body);document.title=article ? `${article.title} | E-reader` : 'Reader | E-reader';finish(view,'reader',focus);
}
function routedArticle() { return /^#(?:library\/)?read\/([a-z0-9-]{1,80})$/.exec(location.hash)?.[1]; }
async function render(focus=false) {
  const version=++renderVersion;
  const id=routedArticle();
  if (!id) return isLibrary() ? renderLibrary(focus) : renderSaved(focus);
  const offlineCopy=saved.get(id);
  if (offlineCopy && (!location.hash.startsWith('#library/') || !navigator.onLine)) return readerFrame(offlineCopy,focus);
  if (cachedOpen?.id===id) return readerFrame(cachedOpen,focus);
  readerFrame(null,false);
  try {
    const article=await fetchArticle(id);
    if (renderVersion!==version) return;
    cachedOpen=article;readerFrame(article,focus);
  } catch {
    if (renderVersion===version) readerFrame(offlineCopy || null,focus,'This article is not saved on this phone. Reconnect to Wi-Fi to open it.');
  }
}
function descriptionClean(value) { return typeof value==='string' && value.length<=220 ? value.trim() : ''; }
function entryOk(e) { return !!e && /^[a-z0-9-]{1,80}$/.test(e.id) && typeof e.id==='string' && typeof e.title==='string' && e.title.length>0 && e.title.length<=250 && typeof e.topic==='string' && e.topic.length>0 && e.topic.length<=100 && Number.isInteger(e.minutes) && e.minutes>0; }
function sourceClean(source) {
  if (!source || typeof source.label!=='string' || !source.label.trim() || typeof source.url!=='string') return undefined;
  try { const url = new URL(source.url);return url.protocol==='https:' && !url.username && !url.password ? {label:source.label,url:url.href} : undefined; } catch { return undefined; }
}
function articleClean(e, id) {
  if (!entryOk(e) || e.id!==id || !Array.isArray(e.blocks) || e.blocks.length===0 || e.blocks.length>500 || !e.blocks.every(x=>x && ['p','h2'].includes(x.type) && typeof x.text==='string' && x.text.trim() && x.text.length<=20000)) throw new Error('Invalid article');
  const sources=(Array.isArray(e.sources)?e.sources.slice(0,24):[]).map(sourceClean).filter(Boolean);
  const source=sourceClean(e.source);
  if (!sources.length && source) sources.push(source);
  return {id:e.id,title:e.title,topic:e.topic,minutes:e.minutes,description:descriptionClean(e.description),blocks:e.blocks.map(({type,text})=>({type,text})),source,sources};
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
async function saveArticle(id, update=false) {
  if (saved.has(id)!==update||saving.has(id)||!shellReady||!storageReady||!navigator.onLine) return;
  saving.add(id);failures.delete(id);status.textContent='';void render();
  try {
    const article=await fetchArticle(id);
    await dbOp('readwrite',store=>store.put(article));
    saved.set(id,article);
    if (routedArticle()===id) cachedOpen=article;
    status.textContent=update?'Download updated on this phone.':'Article saved on this phone.';
    navigator.storage?.persist?.().catch(()=>{});
  } catch (error) {
    const message=update ? 'Could not update. The previous download is still saved.' : error?.name==='QuotaExceededError' ? 'Not saved. This phone is out of space for the reader.' : 'Not saved. Check your Wi-Fi and try again.';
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
function routeChanged() {
  if (removeDialog.open && !removal?.busy) removeDialog.close();
  status.textContent='';cachedOpen=null;void render(true);
  if (isLibrary() && navigator.onLine && Date.now()-lastCatalogCheck>15000) void refreshCatalog();
}
addEventListener('hashchange',routeChanged);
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
