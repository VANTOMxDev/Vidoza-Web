'use strict'
/* Vidoza admin dashboard. Plain-text editing only: every value is rendered
 * with textContent, never innerHTML, so edited content cannot inject HTML. */

const $ = (sel) => document.querySelector(sel)
const clone = (v) => JSON.parse(JSON.stringify(v))

let csrf = ''
let draft = null
let defaults = null
let backups = []

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = text
  return node
}

async function api(path, options = {}) {
  const headers = { Accept: 'application/json' }
  if (options.body) headers['Content-Type'] = 'application/json'
  if (csrf && options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  let data = {}
  try { data = await res.json() } catch { /* keep empty */ }
  if (!res.ok) {
    const e = new Error(data.errorAr || 'حصلت مشكلة. جرّب تاني.')
    e.status = res.status
    throw e
  }
  return data
}

function show(viewId) {
  for (const id of ['setup-view', 'login-view', 'dash-view']) {
    document.getElementById(id).hidden = id !== viewId
  }
  $('#loading').hidden = true
}

function setStatus(text, kind) {
  const s = $('#save-status')
  s.textContent = text
  s.className = kind || ''
}

/* ---------------------------------------------------------- data binding */

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj)
}
function setPath(obj, path, value) {
  const keys = path.split('.')
  let o = obj
  for (const k of keys.slice(0, -1)) o = o[k]
  o[keys[keys.length - 1]] = value
}

function bindInputs() {
  document.querySelectorAll('[data-path]').forEach((input) => {
    const path = input.getAttribute('data-path')
    const value = getPath(draft, path)
    if (input.type === 'checkbox') input.checked = value === true
    else input.value = value == null ? '' : value
    input.oninput = () => {
      setPath(draft, path, input.type === 'checkbox' ? input.checked : input.value)
      setStatus('في تعديلات لسه ما اتحفظتش.', '')
    }
  })
}

/* ---------------------------------------------------------- list editors */

function moveItem(list, index, dir) {
  const j = index + dir
  if (j < 0 || j >= list.length) return false
  const [item] = list.splice(index, 1)
  list.splice(j, 0, item)
  return true
}

function itemTools(list, index, rerender, label) {
  const tools = el('span', 'item-tools')
  const mk = (text, title, fn) => {
    const b = el('button', 'tool-btn', text)
    b.type = 'button'
    b.title = title
    b.onclick = () => { if (fn()) { rerender(); setStatus('في تعديلات لسه ما اتحفظتش.', '') } }
    return b
  }
  tools.append(
    mk('↑', 'طلوع', () => moveItem(list, index, -1)),
    mk('↓', 'نزول', () => moveItem(list, index, 1)),
    mk('حذف', 'حذف ' + label, () => { list.splice(index, 1); return true }),
  )
  return tools
}

function field(labelText, value, onInput, opts = {}) {
  const label = el('label', null, labelText)
  const input = opts.rows ? document.createElement('textarea') : document.createElement('input')
  if (!opts.rows) input.type = 'text'
  if (opts.rows) input.rows = opts.rows
  if (opts.maxlength) input.maxLength = opts.maxlength
  if (opts.dir) input.dir = opts.dir
  input.value = value || ''
  input.oninput = () => { onInput(input.value); setStatus('في تعديلات لسه ما اتحفظتش.', '') }
  label.append(input)
  return label
}

function renderCards(containerId, list, label, bodyMax = 1200) {
  const box = document.getElementById(containerId)
  box.replaceChildren()
  list.forEach((card, i) => {
    const wrap = el('div', 'item-card')
    const head = el('div', 'item-head')
    head.append(el('strong', null, `${label} ${i + 1}`),
      itemTools(list, i, () => renderCards(containerId, list, label, bodyMax), label))
    wrap.append(head,
      field('العنوان', card.title, (v) => { card.title = v }, { maxlength: 160 }),
      field('النص', card.body, (v) => { card.body = v }, { rows: 4, maxlength: bodyMax }))
    box.append(wrap)
  })
  const add = el('button', 'btn-ghost', '+ إضافة ' + label)
  add.type = 'button'
  add.onclick = () => {
    list.push({ title: '', body: '' })
    renderCards(containerId, list, label, bodyMax)
  }
  box.append(add)
}

function renderFaq() {
  const box = $('#faq-editor')
  box.replaceChildren()
  draft.home.faq.forEach((item, i) => {
    const wrap = el('div', 'item-card')
    const head = el('div', 'item-head')
    head.append(el('strong', null, `سؤال ${i + 1}`),
      itemTools(draft.home.faq, i, renderFaq, 'السؤال'))
    wrap.append(head,
      field('السؤال', item.q, (v) => { item.q = v }, { maxlength: 300 }),
      field('الإجابة', item.a, (v) => { item.a = v }, { rows: 3, maxlength: 2000 }))
    box.append(wrap)
  })
}


/* ---------------------------------------------------------- page editor (phase 2) */

const PAGE_LABELS = {
  instagram: 'صفحة إنستجرام', facebook: 'صفحة فيسبوك', x: 'صفحة إكس',
  pinterest: 'صفحة بينترست', threads: 'صفحة ثريدز', tiktok: 'صفحة تيك توك',
  youtube: 'صفحة يوتيوب', snapchat: 'صفحة سناب شات',
  privacy: 'سياسة الخصوصية', terms: 'شروط الاستخدام',
}
let currentPage = 'instagram'

function ensureDraftPages() {
  if (!draft.pages) draft.pages = {}
  for (const id of Object.keys(PAGE_LABELS)) {
    if (!draft.pages[id] && defaults.pages && defaults.pages[id]) {
      draft.pages[id] = clone(defaults.pages[id])
    }
  }
}

function renderPageEditor() {
  const select = $('#page-select')
  const box = $('#page-editor')
  if (!select || !box || !draft) return
  ensureDraftPages()
  if (!select.options.length) {
    for (const [id, label] of Object.entries(PAGE_LABELS)) {
      const opt = document.createElement('option')
      opt.value = id
      opt.textContent = label
      select.append(opt)
    }
    select.onchange = () => { currentPage = select.value; renderPageEditor() }
  }
  select.value = currentPage
  const page = draft.pages[currentPage]
  box.replaceChildren()
  if (!page) { box.append(el('p', 'muted', 'الصفحة دي مش متاحة للتعديل.')); return }
  box.append(
    field('العنوان الرئيسي', page.heroTitle, (v) => { page.heroTitle = v }, { maxlength: 300 }),
    field('الوصف تحت العنوان', page.heroLead, (v) => { page.heroLead = v }, { rows: 3, maxlength: 2000 }),
  )
  const cardsBox = el('div')
  cardsBox.id = 'page-cards-editor'
  box.append(el('h3', null, 'بطاقات الصفحة'), cardsBox)
  renderCards('page-cards-editor', page.cards, 'بطاقة', 4000)
  if (page.faq) {
    box.append(field('عنوان الأسئلة', page.faqTitle, (v) => { page.faqTitle = v }, { maxlength: 300 }))
    const faqBox = el('div')
    faqBox.id = 'page-faq-editor'
    box.append(faqBox)
    const renderPageFaq = () => {
      faqBox.replaceChildren()
      page.faq.forEach((item, i) => {
        const wrap = el('div', 'item-card')
        const head = el('div', 'item-head')
        head.append(el('strong', null, `سؤال ${i + 1}`),
          itemTools(page.faq, i, renderPageFaq, 'السؤال'))
        wrap.append(head,
          field('السؤال', item.q, (v) => { item.q = v }, { maxlength: 300 }),
          field('الإجابة', item.a, (v) => { item.a = v }, { rows: 3, maxlength: 2000 }))
        faqBox.append(wrap)
      })
      const add = el('button', 'btn-ghost', '+ إضافة سؤال')
      add.type = 'button'
      add.onclick = () => { page.faq.push({ q: '', a: '' }); renderPageFaq() }
      faqBox.append(add)
    }
    renderPageFaq()
  }
  box.append(
    field('عنوان قسم التطبيق/الختام', page.crossTitle, (v) => { page.crossTitle = v }, { maxlength: 300 }),
    field('نص قسم التطبيق/الختام', page.crossBody, (v) => { page.crossBody = v }, { rows: 3, maxlength: 2000 }),
  )
}

function renderBackups() {
  const box = $('#backups-list')
  box.replaceChildren()
  if (!backups.length) {
    box.append(el('p', 'muted', 'مفيش نسخ احتياطية لسه. أول حفظ هيعمل نسخة من المحتوى اللي قبله.'))
    return
  }
  for (const id of backups) {
    const row = el('div', 'backup-row')
    const when = new Date(id)
    row.append(el('span', null,
      'نسخة ' + when.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })))
    const btn = el('button', 'btn-ghost', 'استرجاع')
    btn.type = 'button'
    btn.onclick = async () => {
      if (!confirm('استرجاع النسخة دي هيبدل محتوى الموقع الحالي بيها. أكمل؟')) return
      btn.disabled = true
      try {
        const data = await api('/api/admin/restore', { method: 'POST', body: { backupId: id } })
        draft = data.content
        backups = data.backups || []
        refreshEditors()
        setStatus('اتسترجعت النسخة واتنشرت على الموقع.', 'ok')
      } catch (e) {
        setStatus(e.message, 'err')
        btn.disabled = false
      }
    }
    row.append(btn)
    box.append(row)
  }
}

function renderPreview() {
  const box = $('#preview-box')
  box.replaceChildren()
  if (draft.announcement.enabled && draft.announcement.text.trim()) {
    box.append(el('div', 'pv-announce', draft.announcement.text))
  }
  box.append(el('h3', null, draft.home.heroTitle))
  box.append(el('p', 'pv-desc', draft.home.heroDesc))
  box.append(el('h3', null, draft.home.featuresTitle))
  const grid = el('div', 'pv-grid')
  for (const card of draft.home.features) {
    const c = el('div', 'pv-card')
    c.append(el('h4', null, card.title), el('p', null, card.body))
    grid.append(c)
  }
  box.append(grid)
  box.append(el('h3', null, draft.home.howTitle))
  const steps = el('div', 'pv-grid')
  draft.home.steps.forEach((step, i) => {
    const c = el('div', 'pv-card')
    c.append(el('h4', null, `${i + 1}. ${step.title}`), el('p', null, step.body))
    steps.append(c)
  })
  box.append(steps)
  box.append(el('h3', null, draft.home.appTitle))
  box.append(el('p', 'pv-desc', draft.home.appDesc))
  box.append(el('h3', null, draft.home.faqTitle))
  for (const item of draft.home.faq) {
    const d = document.createElement('details')
    d.append(el('summary', null, item.q), el('p', null, item.a))
    box.append(d)
  }
}

function refreshEditors() {
  bindInputs()
  renderCards('features-editor', draft.home.features, 'ميزة')
  renderCards('steps-editor', draft.home.steps, 'خطوة')
  renderFaq()
  renderBackups()
  if (typeof renderPageEditor === 'function') renderPageEditor()
}

/* ---------------------------------------------------------- dashboard */

async function loadDashboard() {
  const data = await api('/api/admin/content')
  csrf = data.csrf || csrf
  defaults = data.defaults
  draft = data.content ? clone(data.content) : clone(defaults)
  if (!draft.pages) draft.pages = {}
  backups = data.backups || []
  refreshEditors()
  show('dash-view')
}

function initTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t === tab))
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.hidden = p.id !== 'tab-' + tab.getAttribute('data-tab')
      })
      if (tab.getAttribute('data-tab') === 'preview') renderPreview()
    }
  })
}

function initActions() {
  $('#faq-add').onclick = () => {
    draft.home.faq.push({ q: '', a: '' })
    renderFaq()
  }
  $('#save-btn').onclick = async () => {
    const btn = $('#save-btn')
    btn.disabled = true
    setStatus('جاري الحفظ والنشر…', '')
    try {
      const data = await api('/api/admin/content', { method: 'POST', body: { content: draft } })
      backups = data.backups || backups
      renderBackups()
      setStatus('اتحفظ واتنشر على الموقع.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      setStatus(e.message, 'err')
    } finally {
      btn.disabled = false
    }
  }
  $('#reset-btn').onclick = () => {
    if (!confirm('إعادة تعيين كل النصوص للافتراضية؟ التعديلات الحالية في المحرر هتضيع، والموقع مش هيتغير غير لما تدوس حفظ ونشر.')) return
    draft = clone(defaults)
    refreshEditors()
    setStatus('اتعينت النصوص الافتراضية في المحرر. دوس حفظ ونشر عشان تسري.', '')
  }
  $('#logout-btn').onclick = async () => {
    try { await api('/api/admin/logout', { method: 'POST', body: {} }) } catch { /* ignore */ }
    csrf = ''
    draft = null
    show('login-view')
  }
}

/* ---------------------------------------------------------- auth views */

function initAuth() {
  $('#setup-form').onsubmit = async (e) => {
    e.preventDefault()
    const pass = $('#setup-pass').value
    const pass2 = $('#setup-pass2').value
    const error = $('#setup-error')
    if (pass !== pass2) { error.textContent = 'كلمتين السر مش زي بعض.'; return }
    try {
      const data = await api('/api/admin/setup', { method: 'POST', body: { password: pass } })
      csrf = data.csrf || ''
      await loadDashboard()
    } catch (err) {
      error.textContent = err.message
    }
  }
  $('#login-form').onsubmit = async (e) => {
    e.preventDefault()
    const error = $('#login-error')
    try {
      const data = await api('/api/admin/login', {
        method: 'POST', body: { password: $('#login-pass').value },
      })
      csrf = data.csrf || ''
      $('#login-pass').value = ''
      await loadDashboard()
    } catch (err) {
      error.textContent = err.message
    }
  }
}

async function init() {
  initTabs()
  initActions()
  initAuth()
  try {
    const state = await api('/api/admin/state')
    if (state.setupRequired) show('setup-view')
    else if (state.authed) { csrf = state.csrf || ''; await loadDashboard() }
    else show('login-view')
  } catch {
    $('#loading').textContent = 'تعذر الاتصال بالخادم. حدّث الصفحة وجرّب تاني.'
  }
}

init()
