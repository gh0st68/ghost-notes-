'use strict';

/* ============================================================
   Ghost Notes — renderer logic
   ============================================================ */

const $  = (sel) => document.querySelector(sel);

const el = {
  folders:      $('#folders'),
  newFolderBtn: $('#newFolderBtn'),
  search:       $('#search'),
  clearSearch:  $('#clearSearch'),
  newNoteBtn:   $('#newNoteBtn'),
  listTitle:    $('#listTitle'),
  notesList:    $('#notesList'),
  emptyList:    $('#emptyList'),
  toolbar:      $('#toolbar'),
  editorActions:$('#editorActions'),
  pinBtn:       $('#pinBtn'),
  deleteBtn:    $('#deleteBtn'),
  editorScroll: $('#editorScroll'),
  editorDate:   $('#editorDate'),
  editor:       $('#editor'),
  emptyEditor:  $('#emptyEditor'),
  fmtPopover:   $('#fmtPopover'),
  ctxMenu:      $('#ctxMenu'),
};

/* ---------------- state ---------------- */
let db = { folders: [], notes: [] };
let activeFolderId = 'all';
let activeNoteId = null;
let searchQuery = '';

const uid = () => 'id-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => Date.now();

// A contenteditable that starts truly empty makes Chromium keep the first typed
// line as a bare text node and only wrap *later* lines in <div> — which would put
// the big "title" styling on line 2. Keeping a leading block element guarantees the
// first visual line is always the title.
const EMPTY_HTML = '<div><br></div>';
function isBlankHtml(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return d.innerText.replace(/​/g, '').trim() === '';
}
function isEditorBlank() {
  return el.editor.innerText.replace(/​/g, '').trim() === '';
}
function updatePlaceholder() {
  el.editor.classList.toggle('is-empty', isEditorBlank());
}
const INLINE_TAGS = new Set(['SPAN', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'A', 'FONT', 'CODE', 'BR', 'IMG', 'MARK', 'SUB', 'SUP']);
// If the editor's content begins with a bare text node / inline run (the old bug,
// or pasted text), wrap that leading run into a <div> so it gets the title style.
function wrapLeadingTitle() {
  const ed = el.editor;
  const first = ed.firstChild;
  if (!first) return false;
  const isInline = (node) =>
    node.nodeType === 3 || (node.nodeType === 1 && INLINE_TAGS.has(node.tagName));
  if (!isInline(first)) return false;
  const div = document.createElement('div');
  while (ed.firstChild && isInline(ed.firstChild)) div.appendChild(ed.firstChild);
  if (!div.childNodes.length) return false;
  ed.insertBefore(div, ed.firstChild);
  return true;
}

// Guarantee there is always a leading block to carry the title styling + caret.
function normalizeEmpty() {
  const html = el.editor.innerHTML;
  if (html === '' || html === '<br>' || el.editor.childNodes.length === 0) {
    el.editor.innerHTML = EMPTY_HTML;
    const r = document.createRange();
    r.setStart(el.editor.firstChild, 0);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
}

/* ---------------- persistence ---------------- */
let saveTimer = null;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const res = await window.api.save(db);
    if (res && res.ok === false) console.warn('[Ghost Notes] save failed:', res.error);
  }, 500);
}

function seed() {
  const fId = uid();
  const nId = uid();
  db = {
    folders: [{ id: fId, name: 'Notes', createdAt: now() }],
    notes: [{
      id: nId,
      folderId: fId,
      body:
        '<div>Welcome to Ghost Notes 👻</div>' +
        '<h2>A calm place to think</h2>' +
        '<p>Ghost Notes is a fast, private notes app — everything stays on your machine.</p>' +
        '<p>Try a few things:</p>' +
        '<ul class="checklist">' +
          '<li class="checked">Open a note from the list</li>' +
          '<li>Click the circle to check things off</li>' +
          '<li>Press <b>Ctrl</b>+<b>N</b> for a new note</li>' +
          '<li>Use the toolbar to make <b>bold</b>, <i>italic</i>, headings &amp; lists</li>' +
        '</ul>' +
        '<p>Pin important notes with the 📌 button, sort them into folders, and search instantly.</p>' +
        '<h3>Tips</h3>' +
        '<ul>' +
          '<li>The first line is always the title</li>' +
          '<li>Right-click a note for quick actions</li>' +
        '</ul>',
      pinned: true,
      createdAt: now(),
      updatedAt: now(),
    }],
  };
}

async function init() {
  const loaded = await window.api.load();
  if (loaded) db = loaded;
  else { seed(); window.api.save(db); }

  // ensure at least one folder exists
  if (db.folders.length === 0) db.folders.push({ id: uid(), name: 'Notes', createdAt: now() });

  renderFolders();
  renderList();
  const first = visibleNotes()[0];
  selectNote(first ? first.id : null);

  bindEvents();
  try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch (_) {}
  window.api.onWinState(() => {});
}

/* ---------------- helpers ---------------- */
function defaultFolderId() { return db.folders[0] ? db.folders[0].id : null; }

function plainText(html) {
  const d = document.createElement('div');
  d.innerHTML = html || '';
  return d.innerText.replace(/ /g, ' ');
}
function deriveTitle(html) {
  const lines = plainText(html).split('\n').map(s => s.trim()).filter(Boolean);
  return lines[0] || 'New Note';
}
function derivePreview(html) {
  const lines = plainText(html).split('\n').map(s => s.trim()).filter(Boolean);
  return lines.slice(1).join('  ') || 'No additional text';
}

function formatDate(ts) {
  const d = new Date(ts);
  const today = new Date();
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(today) - startOf(d)) / 86400000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (dayDiff === 0) return time;
  if (dayDiff === 1) return 'Yesterday';
  if (dayDiff > 1 && dayDiff < 7) return d.toLocaleDateString([], { weekday: 'long' });
  if (d.getFullYear() === today.getFullYear()) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}
function formatFullDate(ts) {
  return new Date(ts).toLocaleString([], {
    month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit',
  });
}

function visibleNotes() {
  let list = db.notes.slice();
  if (activeFolderId !== 'all') list = list.filter(n => n.folderId === activeFolderId);
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(n => (deriveTitle(n.body) + ' ' + plainText(n.body)).toLowerCase().includes(q));
  }
  list.sort((a, b) => (b.pinned - a.pinned) || (b.updatedAt - a.updatedAt));
  return list;
}

/* ---------------- folders ---------------- */
const folderIcon = (active) =>
  `<svg class="f-ic" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" ${active ? 'fill="currentColor" fill-opacity="0.18"' : ''}/></svg>`;

function renderFolders() {
  const total = db.notes.length;
  let html = '';
  // "All Notes" smart folder
  html += `<div class="folder ${activeFolderId === 'all' ? 'active' : ''}" data-folder="all">
      <svg class="f-ic" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>
      <span class="f-name">All Notes</span>
      <span class="f-count">${total}</span>
    </div>`;

  html += `<div class="folder-group-label">Folders</div>`;
  for (const f of db.folders) {
    const count = db.notes.filter(n => n.folderId === f.id).length;
    const active = activeFolderId === f.id;
    html += `<div class="folder ${active ? 'active' : ''}" data-folder="${f.id}">
        ${folderIcon(active)}
        <span class="f-name">${escapeHtml(f.name)}</span>
        <span class="f-count">${count}</span>
      </div>`;
  }
  el.folders.innerHTML = html;
}

/* ---------------- note list ---------------- */
const pinSvg = '<svg class="n-pin" viewBox="0 0 24 24"><path d="M12 17v5"/><path d="M9 2h6l-1 7 3 3v2H7v-2l3-3-1-7Z"/></svg>';

function renderList() {
  const folder = db.folders.find(f => f.id === activeFolderId);
  el.listTitle.textContent = activeFolderId === 'all' ? 'All Notes' : (folder ? folder.name : 'Notes');

  const notes = visibleNotes();
  el.emptyList.hidden = notes.length > 0;

  const pinned = notes.filter(n => n.pinned);
  const rest = notes.filter(n => !n.pinned);

  let html = '';
  const renderItems = (arr) => arr.map(n => {
    const active = n.id === activeNoteId;
    return `<div class="note-item ${active ? 'active' : ''} ${n.pinned ? 'pinned' : ''}" data-note="${n.id}">
        ${n.pinned ? pinSvg : ''}
        <div class="n-title">${escapeHtml(deriveTitle(n.body))}</div>
        <div class="n-row">
          <span class="n-date">${formatDate(n.updatedAt)}</span>
          <span class="n-snip">${escapeHtml(derivePreview(n.body))}</span>
        </div>
      </div>`;
  }).join('');

  if (pinned.length) {
    html += `<div class="list-section-label"><svg class="pin-ic" viewBox="0 0 24 24"><path d="M12 17v5"/><path d="M9 2h6l-1 7 3 3v2H7v-2l3-3-1-7Z"/></svg>Pinned</div>`;
    html += renderItems(pinned);
    if (rest.length) html += `<div class="list-section-label">Notes</div>`;
  }
  html += renderItems(rest);
  el.notesList.innerHTML = html;
}

/* ---------------- editor ---------------- */
function currentNote() { return db.notes.find(n => n.id === activeNoteId) || null; }

function selectNote(id) {
  // flush any pending edit of the previous note before switching
  flushEditor();
  activeNoteId = id;
  const n = currentNote();

  const has = !!n;
  el.toolbar.hidden = !has;
  el.editorActions.hidden = !has;
  el.emptyEditor.hidden = has;
  el.editorScroll.style.visibility = has ? 'visible' : 'hidden';

  if (has) {
    el.editor.innerHTML = (n.body && !isBlankHtml(n.body)) ? n.body : EMPTY_HTML;
    // Correct legacy notes whose first line wasn't a block element, and persist
    // the fix so the list preview matches the editor.
    if (wrapLeadingTitle()) { n.body = el.editor.innerHTML; scheduleSave(); }
    updatePlaceholder();
    el.editorDate.textContent = formatFullDate(n.updatedAt);
    el.pinBtn.classList.toggle('pinned', !!n.pinned);
    el.pinBtn.title = n.pinned ? 'Unpin Note' : 'Pin Note';
  } else {
    el.editor.innerHTML = '';
  }
  renderList();
}

let editTimer = null;
function onEdit() {
  const n = currentNote();
  if (!n) return;
  normalizeEmpty();
  updatePlaceholder();
  n.body = el.editor.innerHTML;
  n.updatedAt = now();
  el.editorDate.textContent = formatFullDate(n.updatedAt);
  clearTimeout(editTimer);
  editTimer = setTimeout(() => { renderList(); }, 280);   // live-update list title/preview
  scheduleSave();
}
function flushEditor() {
  const n = currentNote();
  if (n && el.editor.innerHTML !== n.body) {
    n.body = el.editor.innerHTML;
    n.updatedAt = now();
  }
}

function newNote() {
  // Clear any active search first, or the brand-new (empty) note would be
  // filtered out of the list while still open in the editor — looks like it vanished.
  if (searchQuery) {
    searchQuery = '';
    el.search.value = '';
    el.search.parentElement.classList.remove('has-text');
  }
  const folderId = activeFolderId === 'all' ? defaultFolderId() : activeFolderId;
  const n = { id: uid(), folderId, body: '', pinned: false, createdAt: now(), updatedAt: now() };
  db.notes.unshift(n);
  scheduleSave();
  renderFolders();
  selectNote(n.id);
  el.notesList.scrollTop = 0;
  el.editor.focus();
  // drop the caret onto the first (title) line
  if (el.editor.firstChild) {
    const r = document.createRange();
    r.setStart(el.editor.firstChild, 0);
    r.collapse(true);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }
}

function deleteNote(id) {
  const idx = db.notes.findIndex(n => n.id === id);
  if (idx === -1) return;
  db.notes.splice(idx, 1);
  scheduleSave();
  renderFolders();
  if (activeNoteId === id) {
    const next = visibleNotes()[0];
    selectNote(next ? next.id : null);
  } else {
    renderList();
  }
}

function togglePin(id) {
  const n = db.notes.find(x => x.id === id);
  if (!n) return;
  n.pinned = !n.pinned;
  // intentionally leave updatedAt unchanged so pin/unpin doesn't reorder the list
  if (id === activeNoteId) {
    el.pinBtn.classList.toggle('pinned', n.pinned);
    el.pinBtn.title = n.pinned ? 'Unpin Note' : 'Pin Note';
  }
  scheduleSave();
  renderList();
}

/* ---------------- rich text commands ---------------- */
function exec(cmd, val = null) {
  el.editor.focus();
  document.execCommand(cmd, false, val);
  onEdit();
  updateToolbarState();
}

function selectionAncestor(tag) {
  const sel = window.getSelection();
  if (!sel.rangeCount) return null;
  let node = sel.anchorNode;
  while (node && node !== el.editor) {
    if (node.nodeType === 1 && node.tagName === tag) return node;
    node = node.parentNode;
  }
  return null;
}

function toggleChecklist() {
  el.editor.focus();
  const ul = selectionAncestor('UL');
  if (ul && ul.classList.contains('checklist')) {
    document.execCommand('insertUnorderedList'); // turn list off
  } else if (ul) {
    ul.classList.add('checklist');               // bullet -> checklist
  } else {
    document.execCommand('insertUnorderedList');
    const created = selectionAncestor('UL');
    if (created) created.classList.add('checklist');
  }
  onEdit();
  updateToolbarState();
}

function toggleBullets() {
  el.editor.focus();
  const ul = selectionAncestor('UL');
  if (ul && ul.classList.contains('checklist')) ul.classList.remove('checklist');
  else document.execCommand('insertUnorderedList');
  onEdit();
  updateToolbarState();
}

function setBlock(tag) {
  exec('formatBlock', tag);
  el.fmtPopover.hidden = true;
}

function updateToolbarState() {
  if (el.toolbar.hidden) return;
  const states = { bold: 'bold', italic: 'italic', underline: 'underline', strikeThrough: 'strikeThrough' };
  for (const [cmd] of Object.entries(states)) {
    const btn = el.toolbar.querySelector(`[data-cmd="${cmd}"]`);
    if (!btn) continue;
    let on = false;
    try { on = document.queryCommandState(cmd); } catch (_) {}
    btn.classList.toggle('active', on);
  }
  const ul = selectionAncestor('UL');
  const ol = selectionAncestor('OL');
  el.toolbar.querySelector('[data-action="checklist"]').classList.toggle('active', !!(ul && ul.classList.contains('checklist')));
  el.toolbar.querySelector('[data-action="ul"]').classList.toggle('active', !!(ul && !ul.classList.contains('checklist')));
  el.toolbar.querySelector('[data-action="ol"]').classList.toggle('active', !!ol);
}

/* ---------------- checklist click toggle ---------------- */
el.editor.addEventListener('click', (e) => {
  const li = e.target.closest('ul.checklist > li');
  if (!li) return;
  const rect = li.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const lineH = parseFloat(getComputedStyle(li).lineHeight) || 26;
  // Only the circle: the left gutter of the FIRST line — so clicks on wrapped
  // text or nested items don't accidentally toggle the checkbox.
  if (x <= 26 && y <= lineH + 6) {
    li.classList.toggle('checked');
    onEdit();
  }
});

/* open links with Ctrl/Cmd+click */
el.editor.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.api.openExternal(a.href); }
});

/* ---------------- paste sanitization ---------------- */
// Parsing into a <template> does NOT run scripts or fetch resources, so it's a
// safe place to scrub pasted markup before it ever touches the live document.
const SAFE_ATTRS = new Set(['href', 'class', 'title', 'alt']);
function sanitizeHtml(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const root = tpl.content;
  root.querySelectorAll('script,style,iframe,object,embed,form,link,meta,base,svg,math,title,noscript,input,button')
    .forEach((n) => n.remove());
  root.querySelectorAll('*').forEach((node) => {
    for (const attr of Array.from(node.attributes)) {
      const name = attr.name.toLowerCase();
      const val = (attr.value || '').trim();
      if (name.startsWith('on') || name === 'style' || !SAFE_ATTRS.has(name)) {
        node.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src') && !/^(https?:|mailto:)/i.test(val)) {
        node.removeAttribute(attr.name); // kill javascript:, data:, etc.
      }
    }
  });
  // only our own checklist classes survive — no arbitrary style hooks
  root.querySelectorAll('[class]').forEach((node) => {
    const keep = (node.getAttribute('class') || '').split(/\s+/).filter((c) => c === 'checklist' || c === 'checked');
    if (keep.length) node.setAttribute('class', keep.join(' '));
    else node.removeAttribute('class');
  });
  const holder = document.createElement('div');
  holder.appendChild(root.cloneNode(true));
  return holder.innerHTML;
}

el.editor.addEventListener('paste', (e) => {
  if (!currentNote()) return;
  e.preventDefault();
  const cb = e.clipboardData;
  const html = cb && cb.getData('text/html');
  if (html) document.execCommand('insertHTML', false, sanitizeHtml(html));
  else document.execCommand('insertText', false, (cb && cb.getData('text/plain')) || '');
  // execCommand fires 'input' → onEdit persists.
});

/* ============================================================
   Modal helper (returns a promise)
   ============================================================ */
function modal({ title, message, input, value = '', okText = 'OK', danger = false }) {
  return new Promise((resolve) => {
    const back = $('#modalBackdrop');
    $('#modalTitle').textContent = title;
    const msgEl = $('#modalMsg');
    msgEl.hidden = !message; msgEl.textContent = message || '';
    const inp = $('#modalInput');
    inp.hidden = !input;
    const ok = $('#modalOk');
    ok.textContent = okText;
    ok.className = 'btn ' + (danger ? 'danger' : 'primary');
    back.hidden = false;
    if (input) { inp.value = value; inp.focus(); inp.select(); }

    const done = (val) => {
      back.hidden = true;
      ok.removeEventListener('click', onOk);
      $('#modalCancel').removeEventListener('click', onCancel);
      inp.removeEventListener('keydown', onKey);
      back.removeEventListener('mousedown', onBack);
      resolve(val);
    };
    const onOk = () => done(input ? inp.value.trim() : true);
    const onCancel = () => done(null);
    const onKey = (e) => { if (e.key === 'Enter') onOk(); if (e.key === 'Escape') onCancel(); };
    const onBack = (e) => { if (e.target === back) onCancel(); };
    ok.addEventListener('click', onOk);
    $('#modalCancel').addEventListener('click', onCancel);
    inp.addEventListener('keydown', onKey);
    back.addEventListener('mousedown', onBack);
  });
}

/* ============================================================
   Context menu helper
   ============================================================ */
function showContextMenu(x, y, items) {
  const menu = el.ctxMenu;
  menu.innerHTML = items.map((it, i) =>
    it.sep ? '<div class="ctx-sep"></div>'
           : `<button class="ctx-item ${it.danger ? 'danger' : ''}" data-i="${i}">${it.icon || ''}<span>${it.label}</span></button>`
  ).join('');
  menu.hidden = false;
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.min(x, window.innerWidth - mw - 8) + 'px';
  menu.style.top  = Math.min(y, window.innerHeight - mh - 8) + 'px';

  const close = () => { menu.hidden = true; document.removeEventListener('mousedown', onDoc, true); };
  const onDoc = (e) => { if (!menu.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', onDoc, true), 0);
  menu.onclick = (e) => {
    const btn = e.target.closest('.ctx-item');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const it = items[+btn.dataset.i];
    close();
    it.onClick && it.onClick(rect);
  };
}

const ICONS = {
  pin:   '<svg class="ic" viewBox="0 0 24 24"><path d="M12 17v5"/><path d="M9 2h6l-1 7 3 3v2H7v-2l3-3-1-7Z"/></svg>',
  trash: '<svg class="ic" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m2 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>',
  edit:  '<svg class="ic" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  folder:'<svg class="ic" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
};

/* ============================================================
   Folder actions
   ============================================================ */
async function newFolder() {
  const name = await modal({ title: 'New Folder', input: true, value: 'New Folder', okText: 'Create' });
  if (!name) return;
  const f = { id: uid(), name, createdAt: now() };
  db.folders.push(f);
  scheduleSave();
  activeFolderId = f.id;
  renderFolders();
  renderList();
  selectNote(visibleNotes()[0]?.id ?? null);
}

async function renameFolder(id) {
  const f = db.folders.find(x => x.id === id);
  if (!f) return;
  const name = await modal({ title: 'Rename Folder', input: true, value: f.name, okText: 'Rename' });
  if (!name) return;
  f.name = name;
  scheduleSave();
  renderFolders();
  if (activeFolderId === id) renderList();
}

async function deleteFolder(id) {
  const f = db.folders.find(x => x.id === id);
  if (!f) return;
  const count = db.notes.filter(n => n.folderId === id).length;
  const ok = await modal({
    title: `Delete “${f.name}”?`,
    message: count ? `This will permanently delete ${count} note${count > 1 ? 's' : ''} in this folder.` : 'This folder is empty.',
    okText: 'Delete', danger: true,
  });
  if (!ok) return;
  db.notes = db.notes.filter(n => n.folderId !== id);
  db.folders = db.folders.filter(x => x.id !== id);
  if (db.folders.length === 0) db.folders.push({ id: uid(), name: 'Notes', createdAt: now() });
  if (activeFolderId === id) activeFolderId = 'all';
  scheduleSave();
  renderFolders();
  renderList();
  selectNote(visibleNotes()[0]?.id ?? null);
}

function moveNote(noteId, folderId) {
  const n = db.notes.find(x => x.id === noteId);
  if (!n || n.folderId === folderId) return;
  n.folderId = folderId;
  scheduleSave();
  renderFolders();
  renderList();
}

/* ============================================================
   Event wiring
   ============================================================ */
function bindEvents() {
  // window controls
  $('#winClose').addEventListener('click', () => window.api.close());
  $('#winMinimize').addEventListener('click', () => window.api.minimize());
  $('#winMaximize').addEventListener('click', () => window.api.maximize());

  // about
  const aboutBackdrop = $('#aboutBackdrop');
  const showAbout = () => { aboutBackdrop.hidden = false; };
  const hideAbout = () => { aboutBackdrop.hidden = true; };
  $('#aboutBtn').addEventListener('click', showAbout);
  $('#aboutClose').addEventListener('click', hideAbout);
  aboutBackdrop.addEventListener('mousedown', (e) => { if (e.target === aboutBackdrop) hideAbout(); });
  $('#aboutSite').addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal('https://twistednet.org'); });

  // folders
  el.folders.addEventListener('click', (e) => {
    const f = e.target.closest('.folder');
    if (!f) return;
    activeFolderId = f.dataset.folder;
    searchQuery = ''; el.search.value = ''; el.search.parentElement.classList.remove('has-text');
    renderFolders();
    renderList();
    selectNote(visibleNotes()[0]?.id ?? null);
  });
  el.folders.addEventListener('contextmenu', (e) => {
    const f = e.target.closest('.folder');
    if (!f || f.dataset.folder === 'all') return;
    e.preventDefault();
    const id = f.dataset.folder;
    showContextMenu(e.clientX, e.clientY, [
      { label: 'Rename', icon: ICONS.edit, onClick: () => renameFolder(id) },
      { sep: true },
      { label: 'Delete Folder', icon: ICONS.trash, danger: true, onClick: () => deleteFolder(id) },
    ]);
  });
  el.newFolderBtn.addEventListener('click', newFolder);

  // note list
  el.notesList.addEventListener('click', (e) => {
    const item = e.target.closest('.note-item');
    if (item) selectNote(item.dataset.note);
  });
  el.notesList.addEventListener('contextmenu', (e) => {
    const item = e.target.closest('.note-item');
    if (!item) return;
    e.preventDefault();
    const id = item.dataset.note;
    const n = db.notes.find(x => x.id === id);
    const moveItems = db.folders.map(f => ({
      label: f.name, icon: ICONS.folder, onClick: () => moveNote(id, f.id),
    }));
    showContextMenu(e.clientX, e.clientY, [
      { label: n.pinned ? 'Unpin' : 'Pin', icon: ICONS.pin, onClick: () => togglePin(id) },
      ...(db.folders.length > 1 ? [{ sep: true }, { label: 'Move to…', icon: ICONS.folder, onClick: (rect) => {
        // cascade the submenu off the "Move to…" item, not the original click point
        showContextMenu(rect ? rect.right - 6 : e.clientX, rect ? rect.top : e.clientY, moveItems);
      }}] : []),
      { sep: true },
      { label: 'Delete', icon: ICONS.trash, danger: true, onClick: () => deleteNote(id) },
    ]);
  });

  // search
  el.search.addEventListener('input', () => {
    searchQuery = el.search.value.trim();
    el.search.parentElement.classList.toggle('has-text', !!searchQuery);
    renderList();
  });
  el.clearSearch.addEventListener('click', () => {
    el.search.value = ''; searchQuery = '';
    el.search.parentElement.classList.remove('has-text');
    renderList(); el.search.focus();
  });

  // new note / delete / pin
  el.newNoteBtn.addEventListener('click', newNote);
  el.deleteBtn.addEventListener('click', () => activeNoteId && deleteNote(activeNoteId));
  el.pinBtn.addEventListener('click', () => activeNoteId && togglePin(activeNoteId));

  // editor
  el.editor.addEventListener('input', onEdit);
  el.editor.addEventListener('keyup', updateToolbarState);
  el.editor.addEventListener('mouseup', updateToolbarState);
  document.addEventListener('selectionchange', () => {
    if (document.activeElement === el.editor) updateToolbarState();
  });

  // toolbar
  el.toolbar.addEventListener('click', (e) => {
    const fmt = e.target.closest('[data-fmt-menu]');
    if (fmt) { openFmtPopover(fmt); return; }
    const cmdBtn = e.target.closest('[data-cmd]');
    if (cmdBtn) { exec(cmdBtn.dataset.cmd); return; }
    const actBtn = e.target.closest('[data-action]');
    if (actBtn) {
      const a = actBtn.dataset.action;
      if (a === 'checklist') toggleChecklist();
      else if (a === 'ul') toggleBullets();
      else if (a === 'ol') exec('insertOrderedList');
    }
  });
  el.fmtPopover.addEventListener('click', (e) => {
    const item = e.target.closest('[data-block]');
    if (item) setBlock(item.dataset.block);
  });

  // keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'n') { e.preventDefault(); newNote(); }
    else if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); el.search.focus(); el.search.select(); }
    else if (mod && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); toggleChecklist(); }
    else if (e.key === 'Escape') { el.fmtPopover.hidden = true; el.ctxMenu.hidden = true; $('#aboutBackdrop').hidden = true; }
  });

  // dismiss popover on outside click
  document.addEventListener('mousedown', (e) => {
    if (!el.fmtPopover.hidden && !el.fmtPopover.contains(e.target) && !e.target.closest('[data-fmt-menu]')) {
      el.fmtPopover.hidden = true;
    }
  });
}

function openFmtPopover(anchor) {
  const pop = el.fmtPopover;
  if (!pop.hidden) { pop.hidden = true; return; }
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  pop.style.left = r.left + 'px';
  pop.style.top = (r.bottom + 6) + 'px';
}

/* ---------------- util ---------------- */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// flush before the window closes
// Use the BLOCKING save on quit. An async invoke() can be dropped when the
// renderer is torn down right after, losing the last edits.
window.addEventListener('beforeunload', () => {
  clearTimeout(saveTimer);
  clearTimeout(editTimer);
  flushEditor();
  window.api.saveSync(db);
});

init();
