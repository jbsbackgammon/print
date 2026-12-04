const WORK_SLOTS = ['1', '2', '3'];
const DOCUMENT_MODES = ['qr', 'tournament', 'entry', 'team'];
const MODE_LABELS = { qr: 'QR掲示', tournament: 'トーナメント用紙', entry: '出場申込用紙', team: '団体戦オーダー表' };
const MODE_FILES = { qr: 'notice', tournament: 'tournament-print', entry: 'entry-registration', team: 'team-order' };
const MODE_COLLECTIONS = { qr: 'notices', tournament: 'tournaments', entry: 'entries', team: 'teams' };
const params = new URLSearchParams(location.search);
const legacyStorageKey = slot => slot === '1' ? 'notice-tool-state-v1' : `notice-tool-state-v1-channel-${slot}`;
const storageKeyFor = (mode, slot) => `jbs-notice-work-${mode}-${slot}`;
const historyKeyFor = mode => `jbs-notice-saved-settings-${mode}`;
const LEGACY_HISTORY_KEY = 'jbs-notice-saved-settings';
const lastSlotKey = mode => `jbs-notice-last-slot-${mode}`;
function readLocal(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function readJson(key) {
  try { return JSON.parse(readLocal(key)); } catch { return null; }
}
const requestedChannel = params.get('channel');
const legacySlot = WORK_SLOTS.includes(requestedChannel) ? requestedChannel : '1';
const legacyMode = readJson(legacyStorageKey(legacySlot))?.settings?.mode;
const requestedMode = params.get('mode');
const lastMode = readLocal('jbs-notice-last-mode');
const mode = DOCUMENT_MODES.includes(requestedMode) ? requestedMode
  : DOCUMENT_MODES.includes(lastMode) ? lastMode
  : legacyMode === 'tournament' ? 'tournament' : 'qr';
function lastSlotFor(mode) {
  const slot = readLocal(lastSlotKey(mode));
  return WORK_SLOTS.includes(slot) ? slot : '1';
}
const channel = WORK_SLOTS.includes(requestedChannel) ? requestedChannel : lastSlotFor(mode);
const STORAGE_KEY = storageKeyFor(mode, channel);
const SAVED_SETTINGS_KEY = historyKeyFor(mode);
const DATA_VERSION = 8;
const BRACKET_SIZES = [4, 8, 16, 32];
const BUILD_VERSION = '__BUILD_VERSION__';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const defaultNotice = () => ({
  id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  title: 'ご案内',
  description: 'こちらに説明文を入力してください。\n改行もそのまま反映されます。',
  url: '',
  image: '',
  titleColor: '#000000',
  bodyColor: '#000000',
  backgroundColor: '#ffffff'
});

const defaultTournament = (size = 8) => ({
  id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
  size,
  title: ''
});

const newScreenId = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
const defaultEntry = () => ({ id: newScreenId(), date: '', title: '' });
const defaultTeam = () => ({ id: newScreenId(), count: 3, title: 'BACKGAMMON CLASSIC 2026 例会対抗戦', match: '', leftTeam: '', rightTeam: '' });
const SCREEN_FACTORIES = { qr: defaultNotice, tournament: defaultTournament, entry: defaultEntry, team: defaultTeam };

const defaultState = () => ({
  version: DATA_VERSION,
  settings: { mode: 'qr', orientation: 'portrait', layout: 'single', bracketOrientation: 'portrait' },
  notices: [defaultNotice()],
  tournaments: [defaultTournament()],
  entries: [defaultEntry()],
  teams: [defaultTeam()]
});

let state = loadLocalState();
let imageFiles = [];
let currentPreviewPage = 0;

const pageFormatEl = $('#pageFormat');
const documentModeEl = $('#documentMode');
const bracketOrientationEl = $('#bracketOrientation');
const fixedLandscapeEl = $('#fixedLandscape');
const noticeEditorsEl = $('#noticeEditors');
const previewAreaEl = $('#previewArea');
const pageCountEl = $('#pageCount');
const printPageStyleEl = $('#printPageStyle');

boot();

async function boot() {
  $('#channelSelect').value = channel;
  try {
    localStorage.setItem('jbs-notice-last-mode', mode);
    localStorage.setItem(lastSlotKey(mode), channel);
  } catch { /* storage may be unavailable */ }
  syncPageFormat();
  bindGlobalEvents();
  await loadImageFiles();
  renderAll();
}

function isTournament() { return state.settings.mode === 'tournament'; }
function isFormMode() { return mode === 'entry' || mode === 'team'; }
function activeScreens() { return state[MODE_COLLECTIONS[mode]]; }

function syncPageFormat() {
  const tournament = isTournament();
  documentModeEl.value = state.settings.mode;
  pageFormatEl.value = `${state.settings.orientation}:${state.settings.layout}`;
  bracketOrientationEl.value = state.settings.bracketOrientation;
  pageFormatEl.hidden = mode !== 'qr';
  bracketOrientationEl.hidden = !tournament;
  fixedLandscapeEl.hidden = !isFormMode();
}

function bindGlobalEvents() {
  $('#channelSelect').addEventListener('change', event => {
    const next = event.currentTarget.value;
    if (!WORK_SLOTS.includes(next) || next === channel) return;
    if (!switchWorkspace(mode, next)) event.currentTarget.value = channel;
  });
  $('#saveSettings').addEventListener('click', event => saveSettings(event.currentTarget));
  $('#loadSettings').addEventListener('click', () => {
    renderSavedSettings();
    $('#settingsDialog').showModal();
  });
  $('#closeSettings').addEventListener('click', () => $('#settingsDialog').close());
  documentModeEl.addEventListener('change', () => {
    const next = DOCUMENT_MODES.includes(documentModeEl.value) ? documentModeEl.value : 'qr';
    if (next !== mode && !switchWorkspace(next, lastSlotFor(next))) documentModeEl.value = mode;
  });
  bracketOrientationEl.addEventListener('change', () => {
    state.settings.bracketOrientation = bracketOrientationEl.value === 'landscape' ? 'landscape' : 'portrait';
    commit();
  });
  pageFormatEl.addEventListener('change', () => {
    const [orientation, layout] = pageFormatEl.value.split(':');
    state.settings.orientation = orientation;
    state.settings.layout = layout;
    commit();
  });
  $('#addNotice').addEventListener('click', () => {
    activeScreens().push(SCREEN_FACTORIES[mode]());
    if (mode !== 'qr') currentPreviewPage = activeScreens().length - 1;
    commit();
    requestAnimationFrame(() => $$('.editor-card').at(-1)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  });
  $('#exportJson').addEventListener('click', exportJson);
  $('#importJson').addEventListener('click', () => $('#jsonFile').click());
  $('#jsonFile').addEventListener('change', importJson);
  $('#printPdf').addEventListener('click', printPdf);
  window.addEventListener('resize', () => {
    fitPreviewText();
    updatePreviewZoom();
  });
}

function switchWorkspace(nextMode, nextSlot) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projectState(state, mode)));
  } catch {
    alert('作業内容を保存できませんでした。JSON出力で控えを保存してください。');
    return false;
  }
  const url = new URL(location.href);
  url.searchParams.set('mode', nextMode);
  url.searchParams.set('channel', nextSlot);
  location.href = url.href;
  return true;
}

async function loadImageFiles() {
  try {
    const res = await fetch(`assets/images.json?v=${encodeURIComponent(BUILD_VERSION)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('manifest unavailable');
    const json = await res.json();
    imageFiles = Array.isArray(json) ? json.filter(v => typeof v === 'string') : [];
  } catch {
    imageFiles = [];
  }
}

function renderAll() {
  syncPageFormat();
  renderEditors();
  renderPreview();
  updatePrintPageRule();
  saveLocalState();
}

function commit() { renderAll(); }

function renderEditors() {
  noticeEditorsEl.innerHTML = '';
  if (isTournament()) {
    renderTournamentEditors();
    return;
  }
  if (isFormMode()) {
    renderFormEditors();
    return;
  }
  state.notices.forEach((notice, index) => {
    const card = document.createElement('article');
    card.className = 'editor-card';
    card.dataset.id = notice.id;

    const imageOptions = imageOptionHtml(notice.image);
    card.innerHTML = `
      ${screenSidebar(index)}
      <div class="editor-body">
        <div class="editor-left">
          <div class="jbsui-field editor-title">
            <label for="notice-${index}-title">タイトル</label>
            <input type="text" id="notice-${index}-title" data-key="title" value="${escapeAttr(notice.title)}" placeholder="タイトル">
          </div>
          <div class="jbsui-field editor-image">
            <label for="notice-${index}-image">上部画像</label>
            <select id="notice-${index}-image" data-key="image">${imageOptions}</select>
          </div>
          <div class="jbsui-field editor-url">
            <label for="notice-${index}-url">URL</label>
            <input type="url" id="notice-${index}-url" data-key="url" value="${escapeAttr(notice.url)}" placeholder="https://example.com/">
          </div>
          <div class="jbsui-field editor-description">
            <label for="notice-${index}-description">説明文</label>
            <textarea id="notice-${index}-description" data-key="description" placeholder="説明文">${escapeHtml(notice.description)}</textarea>
          </div>
          <div class="color-row editor-colors">
            ${colorControl('titleColor', 'タイトルカラー', notice.titleColor, index)}
            ${colorControl('bodyColor', '説明文カラー', notice.bodyColor, index)}
            ${colorControl('backgroundColor', '背景カラー', notice.backgroundColor, index)}
          </div>
        </div>
      </div>`;

    bindEditorCard(card, index);
    noticeEditorsEl.append(card);
  });
}

function screenSidebar(index) {
  return `
      <aside class="editor-sidebar">
        <strong>画面${index + 1}</strong>
        <div class="editor-actions">
          <button type="button" class="jbsui-button move-up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="jbsui-button move-down" ${index === activeScreens().length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="jbsui-button duplicate">複製</button>
          <button type="button" class="jbsui-button delete" ${activeScreens().length === 1 ? 'disabled' : ''}>削除</button>
        </div>
      </aside>
  `;
}

function renderTournamentEditors() {
  state.tournaments.forEach((screen, index) => {
    const card = document.createElement('article');
    card.className = 'editor-card';
    card.dataset.id = screen.id;
    card.innerHTML = `
      ${screenSidebar(index)}
      <div class="editor-body tournament-editor-body">
        <div class="jbsui-field">
          <label for="tournament-${index}-size">枠数</label>
          <select id="tournament-${index}-size" data-bracket-size>
            ${BRACKET_SIZES.map(size => `<option value="${size}"${size === screen.size ? ' selected' : ''}>${size}枠</option>`).join('')}
          </select>
        </div>
        <div class="jbsui-field">
          <label for="tournament-${index}-title">タイトル</label>
          <input id="tournament-${index}-title" data-bracket-title type="text" value="${escapeAttr(screen.title)}" placeholder="タイトル">
        </div>
      </div>`;
    const update = () => {
      currentPreviewPage = index;
      renderPreview();
      saveLocalState();
    };
    $('[data-bracket-size]', card).addEventListener('change', event => {
      const size = Number(event.currentTarget.value);
      if (!BRACKET_SIZES.includes(size)) return;
      screen.size = size;
      update();
    });
    $('[data-bracket-title]', card).addEventListener('input', event => {
      screen.title = event.currentTarget.value;
      update();
    });
    card.addEventListener('focusin', () => {
      if (currentPreviewPage !== index) {
        currentPreviewPage = index;
        renderPreview();
      }
    });
    bindScreenActions(card, index);
    noticeEditorsEl.append(card);
  });
}

function formInput(index, key, label, value) {
  return `<div class="jbsui-field">
    <label for="form-${index}-${key}">${label}</label>
    <input type="text" id="form-${index}-${key}" data-form-key="${key}" value="${escapeAttr(value)}">
  </div>`;
}

function renderFormEditors() {
  activeScreens().forEach((screen, index) => {
    const card = document.createElement('article');
    card.className = 'editor-card';
    card.dataset.id = screen.id;
    const fields = mode === 'entry'
      ? formInput(index, 'date', '日付', screen.date) + formInput(index, 'title', 'トーナメント', screen.title)
      : formInput(index, 'title', 'タイトル', screen.title) + `<div class="jbsui-field">
          <label for="form-${index}-count">団体人数</label>
          <select id="form-${index}-count" data-form-key="count">
            ${[3, 5].map(n => `<option value="${n}"${n === screen.count ? ' selected' : ''}>${n}人団体</option>`).join('')}
          </select>
        </div>` + formInput(index, 'match', '試合', screen.match)
          + formInput(index, 'leftTeam', 'チーム（左）', screen.leftTeam)
          + formInput(index, 'rightTeam', 'チーム（右）', screen.rightTeam);
    card.innerHTML = `${screenSidebar(index)}<div class="editor-body form-editor-body${mode === 'team' ? ' team-editor-body' : ''}">${fields}</div>`;
    $$('[data-form-key]', card).forEach(el => {
      const key = el.dataset.formKey;
      el.addEventListener(key === 'count' ? 'change' : 'input', () => {
        screen[key] = key === 'count' ? (Number(el.value) === 5 ? 5 : 3) : el.value;
        currentPreviewPage = index;
        renderPreview();
        saveLocalState();
      });
    });
    card.addEventListener('focusin', () => {
      if (currentPreviewPage !== index) {
        currentPreviewPage = index;
        renderPreview();
      }
    });
    bindScreenActions(card, index);
    noticeEditorsEl.append(card);
  });
}

function bindEditorCard(card, index) {
  $$('[data-key]:not(.color-code)', card).forEach(el => {
    const eventName = el.matches('select') ? 'change' : 'input';
    el.addEventListener(eventName, () => {
      const key = el.dataset.key;
      state.notices[index][key] = el.value;
      renderPreview();
      saveLocalState();
    });
  });

  $$('.color-field', card).forEach(field => {
    const preview = $('.color-preview', field);
    const code = $('.color-code', field);
    const key = code.dataset.key;

    preview.addEventListener('input', () => {
      const color = preview.value.toUpperCase();
      code.value = color;
      state.notices[index][key] = color;
      renderPreview();
      saveLocalState();
    });

    code.addEventListener('input', () => {
      const normalized = normalizeColorCode(code.value);
      if (!normalized) return;
      preview.value = normalized;
      state.notices[index][key] = normalized;
      renderPreview();
      saveLocalState();
    });

    code.addEventListener('blur', () => {
      const current = safeColor(state.notices[index][key], preview.value);
      code.value = current.toUpperCase();
      preview.value = current;
    });
  });

  bindScreenActions(card, index);
}

function bindScreenActions(card, index) {
  const screens = activeScreens();
  $('.move-up', card).addEventListener('click', () => moveNotice(index, -1));
  $('.move-down', card).addEventListener('click', () => moveNotice(index, 1));
  $('.duplicate', card).addEventListener('click', () => {
    const copy = typeof structuredClone === 'function' ? structuredClone(screens[index]) : JSON.parse(JSON.stringify(screens[index]));
    copy.id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    screens.splice(index + 1, 0, copy);
    if (mode !== 'qr') currentPreviewPage = index + 1;
    commit();
  });
  $('.delete', card).addEventListener('click', () => {
    if (screens.length <= 1) return;
    screens.splice(index, 1);
    if (mode !== 'qr') currentPreviewPage = Math.min(index, screens.length - 1);
    commit();
  });
}

function moveNotice(index, delta) {
  const screens = activeScreens();
  const target = index + delta;
  if (target < 0 || target >= screens.length) return;
  [screens[index], screens[target]] = [screens[target], screens[index]];
  if (mode !== 'qr') currentPreviewPage = target;
  commit();
}

function renderPreview() {
  previewAreaEl.innerHTML = '';
  if (isTournament()) {
    renderTournamentPreview();
    return;
  }
  if (isFormMode()) {
    renderFormPreview();
    return;
  }
  const perPage = state.settings.layout === 'split' ? 2 : 1;
  const pages = chunk(state.notices, perPage);
  currentPreviewPage = Math.min(currentPreviewPage, Math.max(0, pages.length - 1));
  pageCountEl.textContent = `${pages.length}ページ / ${state.notices.length}件`;

  renderPreviewNav(pages.length);

  pages.forEach((items, pageIndex) => {
    const wrap = document.createElement('div');
    wrap.className = `preview-page-wrap${pageIndex === currentPreviewPage ? '' : ' preview-page-hidden'}`;

    const page = document.createElement('div');
    page.className = `a4-page ${state.settings.orientation} ${state.settings.layout}`;

    for (let slot = 0; slot < perPage; slot++) {
      const notice = items[slot];
      if (notice) page.append(createNoticePanel(notice));
      else {
        const empty = document.createElement('div');
        empty.className = 'notice-panel empty-panel';
        page.append(empty);
      }
    }
    wrap.append(page);
    previewAreaEl.append(wrap);
  });
  updatePrintPageRule();
  requestAnimationFrame(() => {
    fitPreviewText();
    updatePreviewZoom();
  });
}

function renderPreviewNav(pageTotal) {
  if (pageTotal > 1) {
    const nav = document.createElement('div');
    nav.className = 'preview-nav';
    nav.innerHTML = `
      <button type="button" class="jbsui-button preview-nav-button preview-prev" aria-label="前のページ">←</button>
      <span class="preview-nav-count">${currentPreviewPage + 1} / ${pageTotal}</span>
      <button type="button" class="jbsui-button preview-nav-button preview-next" aria-label="次のページ">→</button>`;
    $('.preview-prev', nav).disabled = currentPreviewPage === 0;
    $('.preview-next', nav).disabled = currentPreviewPage === pageTotal - 1;
    $('.preview-prev', nav).addEventListener('click', () => {
      if (currentPreviewPage <= 0) return;
      currentPreviewPage -= 1;
      renderPreview();
    });
    $('.preview-next', nav).addEventListener('click', () => {
      if (currentPreviewPage >= pageTotal - 1) return;
      currentPreviewPage += 1;
      renderPreview();
    });
    previewAreaEl.append(nav);
  }

}

function renderTournamentPreview() {
  const screens = state.tournaments;
  currentPreviewPage = Math.max(0, Math.min(currentPreviewPage, screens.length - 1));
  pageCountEl.textContent = `${screens.length}ページ`;
  renderPreviewNav(screens.length);
  screens.forEach((screen, index) => {
    const wrap = document.createElement('div');
    wrap.className = `preview-page-wrap${index === currentPreviewPage ? '' : ' preview-page-hidden'}`;
    const sheet = document.createElement('div');
    sheet.className = `a4-page tournament-sheet ${state.settings.bracketOrientation}`;
    const titleLine = document.createElement('div');
    titleLine.className = 'tournament-title-line';
    if (screen.title.trim()) appendFitLines(titleLine, [screen.title.trim()]);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'tournament-bracket');
    svg.setAttribute('aria-label', '空欄のトーナメント表');
    drawTournament(svg, screen.size, state.settings.bracketOrientation);
    sheet.append(titleLine, svg);
    wrap.append(sheet);
    previewAreaEl.append(wrap);
  });
  updatePrintPageRule();
  requestAnimationFrame(() => {
    fitPreviewText();
    updatePreviewZoom();
  });
}


/* Vector templates measured from the supplied A4 landscape PDFs.
   Coordinates use the original 842 x 595 point page. */
function formSvg(content, label) {
  return `<svg class="printed-form" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 842 595" role="img" aria-label="${label}">${content}</svg>`;
}
function formRect(x, y, w, h, fill) {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
}
function formLine(x1, y1, x2, y2, width) {
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#000" stroke-width="${width}"/>`;
}
function formText(x, y, value, size, { fill = '#000', english = false, max = 0 } = {}) {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${english ? ' class="form-english"' : ''}${max ? ` data-fit-width="${max}"` : ''}>${escapeHtml(value)}</text>`;
}
function entryForm(screen) {
  const xs = [50.875, 201.625, 299.875, 398.125, 496.375, 594.625, 692.875, 791.125];
  const y = 53.625, row = 48, bottom = y + row * 10;
  const cx = i => (xs[i] + xs[i + 1]) / 2;
  let s = formRect(xs[0], y, xs[1]-xs[0], row, '#000')
    + formRect(xs[1], y, xs[2]-xs[1], row, '#b7b7b7')
    + formRect(xs[3], y, xs[4]-xs[3], row, '#b7b7b7')
    + formRect(xs[0], y+row, xs[7]-xs[0], row, '#d9d9d9');
  xs.forEach((x,i) => { s += formLine(x, (i===5 || i===6) ? y+row : y, x, bottom, .75); });
  for (let i=0;i<=10;i++) s += formLine(xs[0], y+i*row, xs[7], y+i*row, .75);
  const bilingual = (i, rowIndex, jp, en, white=false, size=13.6) =>
    formText(cx(i), y+rowIndex*row+18, jp, size, {fill:white?'#fff':'#000',max:xs[i+1]-xs[i]-8})
    + formText(cx(i), y+rowIndex*row+32, en, 9.8, {fill:white?'#fff':'#000',english:true,max:xs[i+1]-xs[i]-8});
  s += bilingual(0,0,'エントリーシート','Entry registration',true)
    + bilingual(1,0,'日付','Date')
    + bilingual(3,0,'トーナメント','Tournament',false,11.7)
    + bilingual(0,1,'氏名','Name')
    + bilingual(1,1,'氏名よみ','Japanese Name')
    + bilingual(2,1,'会員種別','Membership Type')
    + bilingual(5,1,'料金','Entry Fee')
    + formText(cx(6), y+row*1.5, '返金・備考', 13.6)
    + formText(cx(2), y+row/2, screen.date, 13.6, {max:xs[3]-xs[2]-10})
    + formText((xs[4]+xs[7])/2, y+row/2, screen.title, 13.6, {max:xs[7]-xs[4]-10});
  return formSvg(s, '出場申込用紙');
}

function teamForm(screen) {
  const xs = [50.1045,139.3558,376.3743,465.6257,702.6442,791.8956];
  const left=xs[0], right=xs[5], width=right-left;
  const top=64.9145, titleBottom=121.6571, headerTop=134.0695, headerBottom=163.0319;
  const rosterBottom=530.0854, sectionGap=12.4124;
  // Keep the original three-player template. For five players, share
  // the available writing space equally across the team and five player rows.
  const summaryBottom=screen.count === 5
    ? headerBottom+(rosterBottom-headerBottom-sectionGap)/6
    : 251.6922;
  const rosterTop=screen.count === 5 ? summaryBottom+sectionGap : 264.1046;
  const positions = screen.count === 5
    ? [['大将','Captain'],['副将','Vice-Captain'],['中堅','Middle'],['次鋒','Second Lead'],['先鋒','Lead']]
    : [['大将','Captain'],['副将','Vice-Captain'],['先鋒','Lead']];
  const cx=i=>(xs[i]+xs[i+1])/2, mid=(left+right)/2;
  const row=(rosterBottom-rosterTop)/positions.length, stroke=1.7732;
  let s=formRect(left,top,width,titleBottom-top,'#000')
    +formRect(left,headerTop,width,headerBottom-headerTop,'#d9d9d9')
    +formRect(xs[2],rosterTop,xs[3]-xs[2],rosterBottom-rosterTop,'#d9d9d9');
  for (const x of xs) {
    s+=formLine(x,headerTop,x,summaryBottom,stroke)+formLine(x,rosterTop,x,rosterBottom,stroke);
  }
  for (const y of [headerTop,headerBottom,summaryBottom]) s+=formLine(left,y,right,y,stroke);
  for(let i=0;i<=positions.length;i++) s+=formLine(left,rosterTop+i*row,right,rosterTop+i*row,stroke);
  s+=formText(mid,(top+titleBottom)/2,screen.title,24.6,{fill:'#fff',max:width-16});
  ['勝敗','チーム','試合','チーム','勝敗'].forEach((label,i)=>{s+=formText(cx(i),(headerTop+headerBottom)/2,label,24.6,{max:xs[i+1]-xs[i]-6});});
  const summaryY=(headerBottom+summaryBottom)/2;
  for (const [i,value] of [[1,screen.leftTeam],[2,screen.match],[3,screen.rightTeam]]) {
    if (value) s+=formText(cx(i),summaryY,value,screen.count===5?21:24.6,{max:xs[i+1]-xs[i]-8});
  }
  const jpSize=screen.count===5?21:24.6, enSize=screen.count===5?10.5:12.3;
  positions.forEach(([jp,en],i)=>{
    const y=rosterTop+(i+.5)*row;
    s+=formText(cx(2),y-enSize/2,jp,jpSize)
      +formText(cx(2),y+jpSize/2,en,enSize,{english:true,max:xs[3]-xs[2]-6});
  });
  return formSvg(s, '団体戦オーダー表');
}

function renderFormPreview() {
  const screens=activeScreens();
  currentPreviewPage=Math.max(0,Math.min(currentPreviewPage,screens.length-1));
  pageCountEl.textContent=`${screens.length}ページ`;
  renderPreviewNav(screens.length);
  screens.forEach((screen,index)=>{
    const wrap=document.createElement('div');
    wrap.className=`preview-page-wrap${index===currentPreviewPage?'':' preview-page-hidden'}`;
    const page=document.createElement('div');
    page.className='a4-page landscape form-sheet';
    page.innerHTML=mode==='entry'?entryForm(screen):teamForm(screen);
    wrap.append(page);
    previewAreaEl.append(wrap);
  });
  updatePrintPageRule();
  // Apply text fitting to vector labels without altering table geometry.
  requestAnimationFrame(()=>{
    $$('[data-fit-width]',previewAreaEl).forEach(el=>{
      const max=Number(el.dataset.fitWidth);
      if(el.getComputedTextLength()>max){
        el.setAttribute('textLength',String(max));
        el.setAttribute('lengthAdjust','spacingAndGlyphs');
      }
    });
    updatePreviewZoom();
  });
}

// Original tournament-print bracket geometry, retained for all eight formats.
function drawTournament(svg, n, orientation){
 const NS='http://www.w3.org/2000/svg';
 const horizontal=orientation==='landscape';
 const w=horizontal?281:194,h=horizontal?164:251;
 svg.setAttribute('viewBox',`0 0 ${w} ${h}`);svg.replaceChildren();
 const margin=3,top=3,boxWidth=horizontal?55:54;
 const addLine=(x1,y1,x2,y2)=>{const el=document.createElementNS(NS,'line');for(const [key,value] of Object.entries({x1,y1,x2,y2}))el.setAttribute(key,value);svg.append(el)};
 const addBox=(x,y,width,height)=>{const el=document.createElementNS(NS,'rect');for(const [key,value] of Object.entries({x,y,width,height}))el.setAttribute(key,value);svg.append(el)};
 function side(count,mirror,finishX){
   const gap=(h-2*top)/count,boxHeight=gap;
   const start=margin+boxWidth,rounds=Math.log2(count);
   const step=(finishX-start)/(horizontal?rounds+.7:rounds);
   const mapX=x=>mirror?w-x:x;
   let previous=Array.from({length:count},(_,i)=>top+gap*(i+.5));
   for(const y of previous)addBox(mirror?w-margin-boxWidth:margin,y-boxHeight/2,boxWidth,boxHeight);
   for(let round=0;round<rounds;round++){
     const x=start+round*step,join=x+step*(horizontal?1:.68),next=[];
     for(let i=0;i<previous.length;i+=2){
       const a=previous[i],b=previous[i+1],middle=(a+b)/2;
       addLine(mapX(x),a,mapX(join),a);
       addLine(mapX(x),b,mapX(join),b);
       addLine(mapX(join),a-1.06,mapX(join),b+1.06);
       if(!horizontal||round===rounds-1){
         addLine(mapX(join),middle,mapX(horizontal?finishX:x+step),middle);
       }
       next.push(middle);
     }
     previous=next;
   }
   return {x:mapX(finishX),y:previous[0]};
 }
 if(horizontal){
   const finalEnd=w/2;
   side(n/2,false,finalEnd);
   side(n/2,true,finalEnd);
   addLine(finalEnd,h/2,finalEnd,h/2-8);
 }else{
   side(n,false,w-margin-4);
 }
}

function createNoticePanel(notice) {
  const panel = document.createElement('section');
  panel.className = 'notice-panel';
  panel.style.setProperty('--notice-bg', safeColor(notice.backgroundColor, '#ffffff'));
  panel.style.setProperty('--title-color', safeColor(notice.titleColor, '#000000'));
  panel.style.setProperty('--body-color', safeColor(notice.bodyColor, '#000000'));
  panel.style.setProperty('--title-size', titleSize(notice.title));
  panel.style.setProperty('--body-size', bodySize(notice.description));

  if (notice.image) {
    const imageWrap = document.createElement('div');
    imageWrap.className = 'notice-image-wrap';
    const img = document.createElement('img');
    img.className = 'notice-image';
    img.alt = '';
    img.src = imagePath(notice.image);
    img.addEventListener('error', () => imageWrap.remove());
    imageWrap.append(img);
    panel.append(imageWrap);
  }

  const content = document.createElement('div');
  content.className = 'notice-content';

  const titleText = String(notice.title || '').trim();
  if (titleText) {
    const title = document.createElement('h3');
    title.className = 'notice-title';
    appendFitLines(title, titleText.split(' '));
    content.append(title);
  }

  const descriptionText = String(notice.description || '').trim();
  if (descriptionText) {
    const description = document.createElement('p');
    description.className = 'notice-description';
    appendFitLines(description, descriptionText.split('\n'));
    content.append(description);
  }

  const normalizedUrl = normalizeUrl(notice.url);
  if (normalizedUrl) {
    const qrBlock = document.createElement('div');
    qrBlock.className = 'notice-qr-block';
    const canvas = document.createElement('canvas');
    canvas.className = 'notice-qr';
    canvas.setAttribute('aria-label', 'QRコード');
    try {
      window.NoticeQR.draw(canvas, normalizedUrl, { size: 1200, quietZone: 4 });
      qrBlock.append(canvas);
    } catch (error) {
      console.warn('QR generation failed:', error);
    }
    content.append(qrBlock);
  }
  panel.append(content);
  return panel;
}

function titleSize() {
  return state.settings.layout === 'split' ? '18.4mm' : '26mm';
}

function bodySize() {
  return state.settings.layout === 'split' ? '9.6mm' : '13mm';
}

function appendFitLines(container, lines) {
  const values = lines.length ? lines : [''];
  values.forEach(value => {
    const line = document.createElement('span');
    line.className = 'fit-line';
    const inner = document.createElement('span');
    inner.className = 'fit-line-inner';
    inner.textContent = value || '\u00A0';
    line.append(inner);
    container.append(line);
  });
}

function fitPreviewText() {
  $$('.fit-line', previewAreaEl).forEach(line => {
    const inner = $('.fit-line-inner', line);
    if (!inner) return;
    inner.style.transform = 'none';
    const available = line.clientWidth;
    const required = inner.scrollWidth;
    if (!available || !required || required <= available) return;
    const scale = available / required;
    inner.style.transform = `scaleX(${scale})`;
  });
}

function updatePreviewZoom() {
  const style = getComputedStyle(previewAreaEl);
  const pixels = value => parseFloat(value) || 0;
  const available = Math.max(1, previewAreaEl.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight));
  const nav = $('.preview-nav', previewAreaEl);
  const availableHeight = Math.max(1, previewAreaEl.clientHeight - pixels(style.paddingTop) - pixels(style.paddingBottom)
    - (nav ? nav.offsetHeight + pixels(style.rowGap) : 0));
  const previewScale = 0.60;
  $$('.preview-page-wrap:not(.preview-page-hidden)', previewAreaEl).forEach(wrap => {
    const page = $('.a4-page', wrap);
    if (!page) return;
    wrap.style.zoom = '1';
    const { width, height } = page.getBoundingClientRect();
    if (!width || !height) return;
    const zoom = Math.min(previewScale, available / width, availableHeight / height);
    wrap.style.zoom = String(zoom);
  });
}

function updatePrintPageRule() {
  const orientation = isFormMode() ? 'landscape' : isTournament() ? state.settings.bracketOrientation : state.settings.orientation;
  printPageStyleEl.textContent = `@page { size: A4 ${orientation}; margin: 0; }`;
}

function imageOptionHtml(current) {
  const files = [...new Set([...(current ? [current] : []), ...imageFiles])];
  return [
    `<option value=""${current ? '' : ' selected'}>画像なし</option>`,
    ...files.map(file => `<option value="${escapeAttr(file)}"${file === current ? ' selected' : ''}>${escapeHtml(file)}</option>`)
  ].join('');
}

function imagePath(file) {
  return `images/${String(file).split('/').map(encodeURIComponent).join('/')}?v=${encodeURIComponent(BUILD_VERSION)}`;
}

function colorControl(key, label, value, index) {
  const fallback = key === 'backgroundColor' ? '#ffffff' : '#000000';
  const color = safeColor(value, fallback);
  return `
    <div class="color-field jbsui-field">
      <label for="notice-${index}-${key}">${label}</label>
      <div class="jbsui-color-control">
        <input type="color" class="color-preview" value="${color}" aria-label="${label}の色プレビュー">
        <input type="text" class="color-code jbsui-hex-input" id="notice-${index}-${key}" data-key="${key}" value="${color.toUpperCase()}" maxlength="7" spellcheck="false" aria-label="${label}のカラーコード">
      </div>
    </div>`;
}

function printPdf() {
  const originalTitle = document.title;
  const firstTitle = String(activeScreens()[0]?.title || '').trim();
  const safeTitle = firstTitle
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  document.title = isFormMode() ? `${MODE_LABELS[mode]}${safeTitle ? `_${safeTitle}` : ''}` : isTournament()
    ? `tournament-print_${safeTitle || `${state.tournaments[0].size}枠_${state.settings.bracketOrientation === 'landscape' ? 'A4横' : 'A4縦'}`}`
    : safeTitle ? `notice_${safeTitle}` : 'notice';

  const restoreTitle = () => {
    document.title = originalTitle;
    window.removeEventListener('afterprint', restoreTitle);
  };

  window.addEventListener('afterprint', restoreTitle);
  window.print();

  // afterprint が発火しない環境向けの保険
  setTimeout(() => {
    if (document.title !== originalTitle) document.title = originalTitle;
  }, 3000);
}

function readSavedSettings() {
  // A legacy entry belongs to the mode active when saved.
  const own = readJson(SAVED_SETTINGS_KEY);
  const entries = Array.isArray(own) ? own : readJson(LEGACY_HISTORY_KEY);
  if (!Array.isArray(entries)) return [];
  return entries.filter(entry => {
    const raw = entry?.state;
    return raw && importedMode(raw) === mode && hasModeData(raw, mode);
  });
}

function saveSettings(button) {
  try {
    const entries = readSavedSettings();
    entries.unshift({ savedAt: new Date().toISOString(), state: projectState(state, mode) });
    localStorage.setItem(SAVED_SETTINGS_KEY, JSON.stringify(entries.slice(0, 100).map(entry => ({ ...entry, state: projectState(normalizeState(entry.state), mode) }))));
    if (window.JBSUI?.showButtonFeedback) window.JBSUI.showButtonFeedback(button);
    else alert('設定を保存しました。');
  } catch (error) {
    console.error('設定保存に失敗しました。', error);
    alert('設定を保存できませんでした。ブラウザの保存設定を確認してください。');
  }
}

function savedLabel(entry) {
  const d = new Date(entry.savedAt);
  const p = n => String(n).padStart(2, '0');
  const date = Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  const title = String(entry.state.notices?.[0]?.title || '').trim() || 'タイトルなし';
  if (entry.state.settings?.mode === 'tournament') {
    const first = entry.state.tournaments?.[0];
    const label = String(first?.title || '').trim();
    const size = first?.size || entry.state.settings.bracketSize || 8;
    const orientation = entry.state.settings.bracketOrientation === 'landscape' ? 'A4横' : 'A4縦';
    return `${date}｜トーナメント用紙 ${label || `${size}枠 ${orientation}`}`;
  }
  if (importedMode(entry.state) === 'entry' || importedMode(entry.state) === 'team') {
    const kind = importedMode(entry.state);
    const first = entry.state[MODE_COLLECTIONS[kind]]?.[0];
    return `${date}｜${MODE_LABELS[kind]} ${first?.title || (kind === 'team' ? `${first?.count || 3}人団体` : first?.date || '')}`.trim();
  }
  return `${date}｜${title}`;
}

function renderSavedSettings() {
  const container = $('#savedSettings');
  container.replaceChildren();
  const entries = readSavedSettings();
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'jbsui-saved-settings-empty';
    empty.textContent = '保存された設定はありません。';
    container.append(empty);
    return;
  }
  entries.forEach(entry => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'jbsui-saved-setting';
    button.textContent = savedLabel(entry);
    button.addEventListener('click', () => {
      try {
        const restored = normalizeForMode(entry.state, mode);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(projectState(restored, mode)));
        state = restored;
        currentPreviewPage = 0;
        syncPageFormat();
        commit();
        $('#settingsDialog').close();
      } catch (error) {
        alert('設定を呼び出せませんでした。');
        console.error(error);
      }
    });
    container.append(button);
  });
}

function exportJson() {
  const data = JSON.stringify(projectState(state, mode), null, 2);
  const blob = new Blob([data], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${MODE_FILES[mode]}_${timestamp()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

async function importJson(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!hasModeData(parsed, importedMode(parsed))) throw new Error('運用書類の設定データではありません。');
    if (importedMode(parsed) !== mode) {
      throw new Error(`${MODE_LABELS[importedMode(parsed)]}を選択してから取り込んでください。`);
    }
    state = normalizeForMode(parsed, mode);
    currentPreviewPage = 0;
    syncPageFormat();
    commit();
  } catch (error) {
    alert(`JSONを読み込めませんでした。\n${error.message}`);
  }
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('JSON形式が正しくありません。');
  const isLegacyDefaultColor = Number(raw.version || 1) < 2;
  const notices = Array.isArray(raw.notices) && raw.notices.length ? raw.notices : [defaultNotice()];
  const legacySize = BRACKET_SIZES.includes(Number(raw.settings?.bracketSize)) ? Number(raw.settings.bracketSize) : 8;
  const tournaments = Array.isArray(raw.tournaments) && raw.tournaments.length ? raw.tournaments : [defaultTournament(legacySize)];
  return {
    version: DATA_VERSION,
    settings: {
      mode: importedMode(raw),
      bracketOrientation: raw.settings?.bracketOrientation === 'landscape' ? 'landscape' : 'portrait',
      orientation: raw.settings?.orientation === 'landscape' ? 'landscape' : 'portrait',
      layout: raw.settings?.layout === 'split' ? 'split' : 'single'
    },
    notices: notices.map(n => ({
      ...defaultNotice(),
      ...n,
      id: n.id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`),
      titleColor: isLegacyDefaultColor && String(n.titleColor || '').toLowerCase() === '#111827'
        ? '#000000'
        : safeColor(n.titleColor, '#000000'),
      bodyColor: isLegacyDefaultColor && String(n.bodyColor || '').toLowerCase() === '#111827'
        ? '#000000'
        : safeColor(n.bodyColor, '#000000'),
      backgroundColor: safeColor(n.backgroundColor, '#ffffff')
    })),
    tournaments: tournaments.map(t => ({
      id: t?.id || defaultTournament().id,
      size: BRACKET_SIZES.includes(Number(t?.size)) ? Number(t.size) : 8,
      title: String(t?.title ?? '')
    })),
    entries: (Array.isArray(raw.entries) && raw.entries.length ? raw.entries : [defaultEntry()]).map(e => ({
      id: e?.id || newScreenId(), date: String(e?.date ?? ''), title: String(e?.title ?? '')
    })),
    teams: (Array.isArray(raw.teams) && raw.teams.length ? raw.teams : [defaultTeam()]).map(t => ({
      id: t?.id || newScreenId(), count: Number(t?.count) === 5 ? 5 : 3,
      title: [t?.event, t?.title].map(v => String(v ?? '').trim()).filter(Boolean).join(' '),
      match: String(t?.match ?? ''), leftTeam: String(t?.leftTeam ?? ''), rightTeam: String(t?.rightTeam ?? '')
    }))
  };
}

function importedMode(raw) {
  return DOCUMENT_MODES.includes(raw?.settings?.mode) ? raw.settings.mode : 'qr';
}

function hasModeData(raw, mode) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (mode === 'tournament') {
    return (Array.isArray(raw.tournaments) && raw.tournaments.length > 0)
      || (Number(raw.version || 1) < 4 && BRACKET_SIZES.includes(Number(raw.settings?.bracketSize)));
  }
  const screens = raw[MODE_COLLECTIONS[mode]];
  return Array.isArray(screens) && screens.length > 0;
}

function projectState(value, mode) {
  if (mode === 'entry' || mode === 'team') return {
    version: DATA_VERSION, settings: { mode }, [MODE_COLLECTIONS[mode]]: value[MODE_COLLECTIONS[mode]]
  };
  if (mode === 'tournament') {
    return {
      version: DATA_VERSION,
      settings: { mode, bracketOrientation: value.settings.bracketOrientation },
      tournaments: value.tournaments
    };
  }
  return {
    version: DATA_VERSION,
    settings: { mode, orientation: value.settings.orientation, layout: value.settings.layout },
    notices: value.notices
  };
}

function normalizeForMode(raw, mode) {
  const normalized = normalizeState(raw);
  normalized.settings.mode = mode;
  return normalized;
}

function loadLocalState() {
  try {
    const own = readJson(STORAGE_KEY);
    const legacy = mode === 'qr' || mode === 'tournament' ? readJson(legacyStorageKey(channel)) : null;
    return normalizeForMode(own || legacy || defaultState(), mode);
  } catch {
    return normalizeForMode(defaultState(), mode);
  }
}

function saveLocalState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(projectState(state, mode))); } catch { /* ignore */ }
}

function normalizeUrl(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  try {
    const url = new URL(text.match(/^https?:\/\//i) ? text : `https://${text}`);
    return url.href;
  } catch {
    return text;
  }
}

function normalizeColorCode(value) {
  const text = String(value || '').trim();
  const withHash = text.startsWith('#') ? text : `#${text}`;
  return /^#[0-9a-f]{6}$/i.test(withHash) ? withHash.toLowerCase() : '';
}

function safeColor(value, fallback) { return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : fallback; }
function chunk(array, size) { return Array.from({ length: Math.ceil(array.length / size) }, (_, i) => array.slice(i * size, i * size + size)); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function escapeAttr(value) { return escapeHtml(value).replace(/`/g, '&#96;'); }
function timestamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}
