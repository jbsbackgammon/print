const STORAGE_KEY = 'notice-tool-state-v1';
const DATA_VERSION = 2;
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

const defaultState = () => ({
  version: DATA_VERSION,
  settings: { orientation: 'portrait', layout: 'single' },
  notices: [defaultNotice()]
});

let state = loadLocalState();
let imageFiles = [];
let currentPreviewPage = 0;

const orientationEl = $('#orientation');
const layoutModeEl = $('#layoutMode');
const noticeEditorsEl = $('#noticeEditors');
const previewAreaEl = $('#previewArea');
const pageCountEl = $('#pageCount');
const printPageStyleEl = $('#printPageStyle');

boot();

async function boot() {
  orientationEl.value = state.settings.orientation;
  layoutModeEl.value = state.settings.layout;
  bindGlobalEvents();
  await loadImageFiles();
  renderAll();
}

function bindGlobalEvents() {
  orientationEl.addEventListener('change', () => {
    state.settings.orientation = orientationEl.value;
    commit();
  });
  layoutModeEl.addEventListener('change', () => {
    state.settings.layout = layoutModeEl.value;
    commit();
  });
  $('#addNotice').addEventListener('click', () => {
    state.notices.push(defaultNotice());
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
  renderEditors();
  renderPreview();
  updatePrintPageRule();
  saveLocalState();
}

function commit() { renderAll(); }

function renderEditors() {
  noticeEditorsEl.innerHTML = '';
  state.notices.forEach((notice, index) => {
    const card = document.createElement('article');
    card.className = 'editor-card';
    card.dataset.id = notice.id;

    const imageOptions = imageOptionHtml(notice.image);
    card.innerHTML = `
      <aside class="editor-sidebar">
        <strong>案内${index + 1}</strong>
        <div class="editor-actions">
          <button type="button" class="jbsui-button move-up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button type="button" class="jbsui-button move-down" ${index === state.notices.length - 1 ? 'disabled' : ''}>↓</button>
          <button type="button" class="jbsui-button duplicate">複製</button>
          <button type="button" class="jbsui-button delete" ${state.notices.length === 1 ? 'disabled' : ''}>削除</button>
        </div>
      </aside>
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
          <div class="color-row editor-colors">
            ${colorControl('titleColor', 'タイトル', notice.titleColor, index)}
            ${colorControl('bodyColor', '説明文', notice.bodyColor, index)}
            ${colorControl('backgroundColor', '背景', notice.backgroundColor, index)}
          </div>
        </div>
        <div class="jbsui-field editor-description">
          <label for="notice-${index}-description">説明文</label>
          <textarea id="notice-${index}-description" data-key="description" placeholder="説明文">${escapeHtml(notice.description)}</textarea>
        </div>
      </div>`;

    bindEditorCard(card, index);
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

  $('.move-up', card).addEventListener('click', () => moveNotice(index, -1));
  $('.move-down', card).addEventListener('click', () => moveNotice(index, 1));
  $('.duplicate', card).addEventListener('click', () => {
    const copy = typeof structuredClone === 'function' ? structuredClone(state.notices[index]) : JSON.parse(JSON.stringify(state.notices[index]));
    copy.id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
    state.notices.splice(index + 1, 0, copy);
    commit();
  });
  $('.delete', card).addEventListener('click', () => {
    if (state.notices.length <= 1) return;
    state.notices.splice(index, 1);
    commit();
  });
}

function moveNotice(index, delta) {
  const target = index + delta;
  if (target < 0 || target >= state.notices.length) return;
  [state.notices[index], state.notices[target]] = [state.notices[target], state.notices[index]];
  commit();
}

function renderPreview() {
  previewAreaEl.innerHTML = '';
  const perPage = state.settings.layout === 'split' ? 2 : 1;
  const pages = chunk(state.notices, perPage);
  currentPreviewPage = Math.min(currentPreviewPage, Math.max(0, pages.length - 1));
  pageCountEl.textContent = `${pages.length}ページ / ${state.notices.length}件`;

  if (pages.length > 1) {
    const nav = document.createElement('div');
    nav.className = 'preview-nav';
    nav.innerHTML = `
      <button type="button" class="jbsui-button preview-nav-button preview-prev" aria-label="前のページ">←</button>
      <span class="preview-nav-count">${currentPreviewPage + 1} / ${pages.length}</span>
      <button type="button" class="jbsui-button preview-nav-button preview-next" aria-label="次のページ">→</button>`;
    $('.preview-prev', nav).disabled = currentPreviewPage === 0;
    $('.preview-next', nav).disabled = currentPreviewPage === pages.length - 1;
    $('.preview-prev', nav).addEventListener('click', () => {
      if (currentPreviewPage <= 0) return;
      currentPreviewPage -= 1;
      renderPreview();
    });
    $('.preview-next', nav).addEventListener('click', () => {
      if (currentPreviewPage >= pages.length - 1) return;
      currentPreviewPage += 1;
      renderPreview();
    });
    previewAreaEl.append(nav);
  }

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
  const available = Math.max(260, previewAreaEl.clientWidth - 44);
  const previewScale = 0.60;
  $$('.preview-page-wrap:not(.preview-page-hidden)', previewAreaEl).forEach(wrap => {
    const page = $('.a4-page', wrap);
    if (!page) return;
    wrap.style.zoom = '1';
    const width = page.getBoundingClientRect().width;
    const zoom = Math.min(previewScale, (available / width) * previewScale);
    wrap.style.zoom = String(zoom);
  });
}

function updatePrintPageRule() {
  const orientation = state.settings.orientation === 'landscape' ? 'landscape' : 'portrait';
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
  const firstTitle = String(state.notices?.[0]?.title || '').trim();
  const safeTitle = firstTitle
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();

  document.title = safeTitle ? `notice_${safeTitle}` : 'notice';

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

function exportJson() {
  const data = JSON.stringify({ ...state, version: DATA_VERSION }, null, 2);
  const blob = new Blob([data], { type: 'application/json;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `notice_${timestamp()}.json`;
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
    state = normalizeState(parsed);
    orientationEl.value = state.settings.orientation;
    layoutModeEl.value = state.settings.layout;
    commit();
  } catch (error) {
    alert(`JSONを読み込めませんでした。\n${error.message}`);
  }
}

function normalizeState(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('JSON形式が正しくありません。');
  const isLegacyDefaultColor = Number(raw.version || 1) < 2;
  const notices = Array.isArray(raw.notices) && raw.notices.length ? raw.notices : [defaultNotice()];
  return {
    version: DATA_VERSION,
    settings: {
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
    }))
  };
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeState(JSON.parse(raw)) : defaultState();
  } catch {
    return defaultState();
  }
}

function saveLocalState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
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
