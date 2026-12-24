'use strict';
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

/* A render target can be absent when a stale cached admin.html meets a
 * newer admin.js (or vice versa) across a deploy. Clearing must never
 * throw «Cannot read properties of null (reading 'replaceChildren')»:
 * callers check the boolean / guard and skip only that section, so a
 * missing container degrades one panel instead of killing the whole
 * dashboard script. Real data errors still surface via api(). */
function clearEl(node) {
  if (!node) return false
  node.replaceChildren()
  return true
}

async function api(path, options = {}) {
  const headers = { Accept: 'application/json' }
  if (options.body) headers['Content-Type'] = 'application/json'
  if (csrf && options.method && options.method !== 'GET') headers['X-CSRF-Token'] = csrf
  let res
  try {
    res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    const e = new Error('تعذر الاتصال بالخادم. تأكد من الإنترنت وجرّب تاني.')
    e.status = 0
    throw e
  }
  let data = {}
  try { data = await res.json() } catch { /* keep empty */ }
  if (!res.ok) {
    // A non-JSON error (gateway/deploy window) must say so with its
    // status instead of the bare generic message, so a transient
    // 502/503 is distinguishable from a wrong password (401 JSON).
    const e = new Error(data.errorAr ||
      `الخادم رد بخطأ مؤقت (${res.status}). استنى ثواني وجرّب تاني.`)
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

/* URL fields show a fixed https:// prefix; the input holds only the
 * remainder, while the stored value is always the full https URL.
 * Pasting a full http(s):// URL strips its scheme instead of doubling. */
function urlRemainder(value) {
  return String(value || '').trim().replace(/^https?:\/\//i, '').replace(/^\/\//, '')
}
function urlStored(remainder) {
  const rest = urlRemainder(remainder)
  return rest ? 'https://' + rest : ''
}

function bindInputs() {
  document.querySelectorAll('[data-path]').forEach((input) => {
    const path = input.getAttribute('data-path')
    const value = getPath(draft, path)
    const isUrl = input.getAttribute('data-url') === '1'
    if (input.type === 'checkbox') input.checked = value === true
    else if (isUrl) input.value = urlRemainder(value)
    else input.value = value == null ? '' : value
    input.oninput = () => {
      if (input.type === 'checkbox') setPath(draft, path, input.checked)
      else if (isUrl) {
        const rest = urlRemainder(input.value)
        if (rest !== input.value) input.value = rest
        setPath(draft, path, urlStored(rest))
      } else setPath(draft, path, input.value)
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
  if (!clearEl(box)) return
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
  if (!clearEl(box)) return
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
  clearEl(box)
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
      clearEl(faqBox)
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
  if (!clearEl(box)) return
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
  if (!clearEl(box) || !draft) return
  if (announcementEffectiveNow(draft.announcement) && draft.announcement.text.trim()) {
    box.append(el('div', 'pv-announce', draft.announcement.text))
  } else if (draft.announcement.enabled && draft.announcement.text.trim()) {
    box.append(el('p', 'muted',
      'شريط الإعلان مفعّل بس بره وقت الجدولة دلوقتي، فمش ظاهر في المعاينة ولا على الموقع.'))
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
  box.append(el('h3', null, 'أيقونات روابط التواصل في الفوتر'))
  ensureLinksVisibility()
  const socialRow = el('div', 'pv-social')
  let anySocial = false
  for (const [k, label] of Object.entries(LINK_LABELS)) {
    const href = k === 'facebook'
      ? (draft.links.facebook || defaults?.links?.facebook || '')
      : (draft.links[k] || '')
    if (!href || draft.linksVisibility[k] === false) continue
    anySocial = true
    socialRow.append(el('span', 'pv-social-chip social-' + k, label))
  }
  if (!anySocial) socialRow.append(el('span', 'muted', 'مفيش أيقونات ظاهرة في الفوتر.'))
  box.append(socialRow)
  box.append(el('h3', null, draft.home.appTitle))
  box.append(el('p', 'pv-desc', draft.home.appDesc))
  box.append(el('h3', null, draft.home.faqTitle))
  for (const item of draft.home.faq) {
    const d = document.createElement('details')
    d.append(el('summary', null, item.q), el('p', null, item.a))
    box.append(d)
  }
}

/* Footer icon visibility (eye toggle beside each link). Default is
 * visible; content saved before this feature has no map at all. */
const LINK_LABELS = {
  facebook: 'فيسبوك', instagram: 'إنستجرام', x: 'إكس', youtube: 'يوتيوب',
  tiktok: 'تيك توك', telegram: 'تيليجرام', whatsapp: 'واتساب',
}
function ensureLinksVisibility() {
  if (!draft.linksVisibility || typeof draft.linksVisibility !== 'object') {
    draft.linksVisibility = {}
  }
  for (const k of Object.keys(LINK_LABELS)) {
    if (draft.linksVisibility[k] !== false) draft.linksVisibility[k] = true
  }
}
function renderLinkEyes() {
  ensureLinksVisibility()
  document.querySelectorAll('[data-link-eye]').forEach((btn) => {
    const k = btn.getAttribute('data-link-eye')
    const visible = draft.linksVisibility[k] !== false
    btn.classList.toggle('is-hidden', !visible)
    btn.setAttribute('aria-pressed', String(visible))
    btn.setAttribute('aria-label',
      (visible ? 'إخفاء أيقونة ' : 'إظهار أيقونة ') + (LINK_LABELS[k] || k))
  })
}
function initLinkEyes() {
  document.querySelectorAll('[data-link-eye]').forEach((btn) => {
    btn.onclick = () => {
      if (!draft) return
      ensureLinksVisibility()
      const k = btn.getAttribute('data-link-eye')
      draft.linksVisibility[k] = draft.linksVisibility[k] === false
      renderLinkEyes()
      setStatus('في تعديلات لسه ما اتحفظتش.', '')
    }
  })
}

function refreshEditors() {
  bindInputs()
  renderAnnouncementSchedule()
  renderLinkEyes()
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
  loadAppAnnouncement()
  loadAlerts()
}

/* ---------------------------------------------------------- app announcement */

let appAnn = null

function annStatus(text, kind) {
  const s = $('#app-ann-status')
  s.textContent = text
  s.className = kind || ''
}

function renderAppAnnPreview() {
  const title = $('#app-ann-title').value.trim()
  const text = $('#app-ann-text').value.trim()
  const url = urlStored($('#app-ann-url').value)
  $('#app-ann-pv-title').textContent = title || 'عنوان الإشعار'
  $('#app-ann-pv-text').textContent = text || 'نص الإشعار هيظهر هنا…'
  $('#app-ann-pv-url').textContent = url
}

function renderAppAnnState() {
  const state = $('#app-ann-state')
  if (!appAnn) {
    state.textContent = 'مفيش إشعار مرسل لسه. اكتب الإشعار ودوس «إرسال الإشعار».'
    state.className = 'ann-state'
    return
  }
  const when = appAnn.updatedAt
    ? new Date(appAnn.updatedAt).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
    : '—'
  state.textContent = appAnn.enabled
    ? `الإشعار مفعّل وبيظهر في التطبيق. آخر إرسال: ${when}`
    : `الإشعار موقوف ومش بيظهر في التطبيق. آخر إرسال: ${when}`
  state.className = 'ann-state' + (appAnn.enabled ? ' on' : '')
}

function renderPushState(configured) {
  const el = $('#app-ann-push-state')
  if (!el) return
  if (configured === true) {
    el.textContent = 'الإرسال الفوري (Firebase) مفعّل وجاهز.'
    el.className = 'ann-state on'
  } else if (configured === false) {
    el.textContent = 'الإرسال الفوري (Firebase) مش مفعّل على الخادم؛ الإشعار هيظهر عند فتح التطبيق.'
    el.className = 'ann-state'
  } else {
    el.textContent = 'تعذر تحميل حالة الإرسال الفوري.'
    el.className = 'ann-state'
  }
}

function fillAppAnnForm() {
  $('#app-ann-title').value = appAnn?.title || ''
  $('#app-ann-text').value = appAnn?.text || ''
  $('#app-ann-url').value = urlRemainder(appAnn?.url)
  $('#app-ann-enabled').checked = appAnn?.enabled === true
  renderAppAnnState()
  renderAppAnnPreview()
}

async function loadAppAnnouncement() {
  try {
    const data = await api('/api/admin/app-announcement')
    appAnn = data.announcement || null
    renderPushState(data.pushConfigured === true)
    if (data.csrf) csrf = data.csrf
  } catch {
    appAnn = null
    renderPushState(null)
    $('#app-ann-state').textContent = 'تعذر تحميل حالة الإشعار. حدّث الصفحة وجرّب تاني.'
  }
  fillAppAnnForm()
}

function appAnnFields() {
  return {
    title: $('#app-ann-title').value.trim(),
    text: $('#app-ann-text').value.trim(),
    url: urlStored($('#app-ann-url').value),
  }
}

async function postAppAnnouncement(body, okText) {
  const sendBtn = $('#app-ann-send')
  const saveBtn = $('#app-ann-save')
  sendBtn.disabled = true
  saveBtn.disabled = true
  annStatus('جاري الإرسال…', '')
  try {
    const data = await api('/api/admin/app-announcement', { method: 'POST', body })
    appAnn = data.announcement || null
    fillAppAnnForm()
    // Instant FCM push result (server reports configured/ok only).
    if (body.send && data.push?.ok) {
      annStatus('اترسل الإشعار فورًا على تليفونات المستخدمين.', 'ok')
    } else if (body.send && data.push && !data.push.configured) {
      annStatus('اتحفظ الإشعار وهيظهر عند فتح التطبيق. الإرسال الفوري محتاج سر Firebase على الخادم.', 'ok')
    } else if (body.send && data.push && !data.push.ok) {
      annStatus('اتحفظ الإشعار، بس الإرسال الفوري فشل. هيظهر عند فتح التطبيق.', 'err')
    } else {
      annStatus(okText, 'ok')
    }
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    annStatus(e.message, 'err')
  } finally {
    sendBtn.disabled = false
    saveBtn.disabled = false
  }
}

function initAppAnnouncement() {
  for (const id of ['app-ann-title', 'app-ann-text', 'app-ann-url']) {
    document.getElementById(id).oninput = (e) => {
      if (id === 'app-ann-url') {
        const rest = urlRemainder(e.target.value)
        if (rest !== e.target.value) e.target.value = rest
      }
      renderAppAnnPreview()
    }
  }
  $('#app-ann-send').onclick = () => {
    const fields = appAnnFields()
    if (!fields.title && !fields.text) {
      annStatus('اكتب عنوان أو نص للإشعار الأول.', 'err')
      return
    }
    if (!confirm('إرسال الإشعار ده لمستخدمين التطبيق؟ هيوصلهم فورًا على التليفون.')) return
    postAppAnnouncement(
      { send: true, enabled: true, announcement: fields },
      'اترسل الإشعار.')
  }
  $('#app-ann-save').onclick = () => {
    postAppAnnouncement(
      { send: false, enabled: $('#app-ann-enabled').checked, announcement: appAnnFields() },
      'اتحفظت حالة الإشعار.')
  }
}


/* ---------------------------------------------------------- statistics + platform status */

const PLATFORM_LABELS = {
  instagram: 'إنستجرام', facebook: 'فيسبوك', x: 'إكس', pinterest: 'بينترست',
  threads: 'ثريدز', tiktok: 'تيك توك', youtube: 'يوتيوب', snapchat: 'سناب شات',
}
const STATE_LABELS = {
  ok: 'شغالة', warning: 'في فشل أخير', down: 'واقفة غالبًا', unknown: 'لسه مفيش بيانات',
}
// Phase 5A Platform Health Monitor states.
const HEALTH_LABELS = {
  operational: 'شغالة', degraded: 'أداء متدهور', unavailable: 'غير متاحة حاليًا',
  authentication_required: 'محتاجة تسجيل دخول / حجب',
  unsupported_content: 'محتوى غير مدعوم', unknown: 'لسه مفيش بيانات',
}
let statsDays = 7
let statsLoaded = false
let statsSource = 'all' // 'all' | 'web' (الموقع) | 'app' (التطبيق)
let statusSource = 'web'
let lastStatsData = null
const SOURCE_LABELS = { all: 'الكل', web: 'الموقع', app: 'التطبيق' }

function fmtNum(n) { return Number(n || 0).toLocaleString('ar-EG') }
function fmtRate(r) { return r == null ? '—' : fmtNum(r) + '٪' }
function fmtWhen(ts) {
  return ts ? new Date(ts).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
}
function barRow(label, value, max, cls) {
  const wrap = el('div')
  const track = el('div', 'bar-track')
  const fill = el('div', 'bar-fill' + (cls ? ' ' + cls : ''))
  fill.style.width = (max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0) + '%'
  track.append(fill)
  wrap.append(track)
  return wrap
}

function statsView(data, source) {
  return (data.sources && data.sources[source]) || data
}

function renderStats(data) {
  data = statsView(data, statsSource)
  const totals = $('#stats-totals')
  clearEl(totals)
  const cards = [
    [data.totals.analyses, 'تحليل'],
    [data.totals.downloads, 'بدء تنزيل'],
    [fmtRate(data.totals.analyseSuccessRate), 'نسبة نجاح التحليل'],
    [fmtRate(data.totals.downloadSuccessRate), 'نسبة نجاح التنزيل'],
  ]
  for (const [num, lbl] of cards) {
    const card = el('div', 'stat-card')
    card.append(el('span', 'num', typeof num === 'number' ? fmtNum(num) : num),
      el('span', 'lbl', lbl))
    if (totals) totals.append(card)
  }

  const box = $('#stats-platforms')
  clearEl(box)
  const maxA = Math.max(0, ...data.platforms.map((p) => p.analyses))
  const maxD = Math.max(0, ...data.platforms.map((p) => p.downloads))
  if (!maxA && !maxD) {
    if (box) box.append(el('p', 'muted', 'لسه مفيش أرقام في الفترة دي. الأرقام هتبدأ تتجمع من أول تحليل أو تنزيل بعد التحديث ده.'))
  }
  for (const p of data.platforms) {
    const row = el('div', 'stat-row')
    const head = el('div', 'stat-row-head')
    head.append(el('strong', null, PLATFORM_LABELS[p.id] || p.id))
    const nums = el('span', 'nums')
    nums.append(
      el('span', null, 'تحليلات '), el('b', null, fmtNum(p.analyses)),
      el('span', null, ' (نجاح ' + fmtRate(p.analyseSuccessRate) + ') · تنزيلات '),
      el('b', null, fmtNum(p.downloads)),
      el('span', null, ' (نجاح ' + fmtRate(p.downloadSuccessRate) + ')'),
    )
    head.append(nums)
    row.append(head, barRow('analyses', p.analyses, maxA, ''), barRow('downloads', p.downloads, maxD, 'dl'))
    const legend = el('div', 'bar-legend')
    legend.append(el('span', null, 'الأحمر: تحليلات'), el('span', null, 'الدهبي: تنزيلات'))
    row.append(legend)
    if (box) box.append(row)
  }

  const daily = $('#stats-daily')
  clearEl(daily)
  const maxDay = Math.max(0, ...data.daily.map((d) => Math.max(d.analyses, d.downloads)))
  for (const d of data.daily) {
    const row = el('div', 'daily-row')
    row.append(el('span', 'day', d.day))
    const track = el('div', 'bar-track')
    const fill = el('div', 'bar-fill')
    fill.style.width = (maxDay > 0 ? Math.max(2, Math.round((d.analyses / maxDay) * 100)) : 0) + '%'
    track.append(fill)
    row.append(track, el('span', 'nums',
      fmtNum(d.analyses) + ' تحليل · ' + fmtNum(d.downloads) + ' تنزيل'))
    if (daily) daily.append(row)
  }
}

function fmtMs(ms) {
  if (ms == null) return '—'
  return ms >= 1000 ? fmtNum(Math.round(ms / 100) / 10) + ' ثانية'
    : fmtNum(ms) + ' مللي ثانية'
}

function renderPlatformStatus(data) {
  const view = statsView(data, statusSource)
  const box = $('#platform-status-list')
  clearEl(box)
  for (const st of view.status) {
    const health = st.healthState || st.state
    const card = el('div', 'status-card')
    const head = el('div', 'status-card-head')
    head.append(el('strong', null, PLATFORM_LABELS[st.id] || st.id),
      el('span', 'state-pill', SOURCE_LABELS[statusSource]),
      el('span', 'state-pill state-' + health,
        st.healthLabelAr || HEALTH_LABELS[health] || STATE_LABELS[st.state] || health))
    card.append(head)
    const line = (label, value) => {
      const p = el('p', 'status-line')
      p.append(el('span', null, label + ': '), el('b', null, value))
      return p
    }
    card.append(
      line('آخر نجاح', fmtWhen(st.lastSuccessAt)),
      line('آخر فشل', fmtWhen(st.lastFailureAt)),
    )
    if (st.healthSince) card.append(line('الحالة الحالية من', fmtWhen(st.healthSince)))
    if (st.successRate != null) {
      card.append(line('معدل النجاح',
        fmtRate(st.successRate) + ' (' + fmtNum(st.successCount) + ' نجاح / ' +
        fmtNum(st.failureCount) + ' فشل)'))
    }
    if (st.avgLatencyMs != null) {
      card.append(line('متوسط زمن الاستجابة', fmtMs(st.avgLatencyMs)))
    }
    if (st.lastLatencyMs != null) {
      card.append(line('آخر زمن استجابة', fmtMs(st.lastLatencyMs)))
    }
    if (st.lastFailureReasonAr) card.append(line('سبب آخر فشل', st.lastFailureReasonAr))
    if (st.faultStreak > 0) {
      card.append(line('أعطال منصة متتالية', fmtNum(st.faultStreak) + ' مرة'))
    } else if (st.consecutiveFailures > 0) {
      card.append(line('فشل متتالي', fmtNum(st.consecutiveFailures) + ' مرة'))
    }
    if (box) box.append(card)
  }
  renderHealthHistory(data)
  renderDiagnosticLogs(data)
}

function renderHealthHistory(data) {
  const box = $('#health-history')
  if (!clearEl(box)) return
  const rows = (data.healthHistory || []).filter(
    (r) => statusSource === 'all' || r.source === statusSource)
  if (!rows.length) {
    box.append(el('p', 'muted', 'لسه مفيش تغيّرات حالة مسجلة. هتظهر هنا أول ما حالة منصة تتغير من الاستخدام الفعلي.'))
    return
  }
  for (const r of rows) {
    const row = el('div', 'backup-row')
    row.append(el('span', null,
      (PLATFORM_LABELS[r.platform] || r.platform) + ' (' +
      (SOURCE_LABELS[r.source] || r.source) + '): ' +
      (r.fromState ? (HEALTH_LABELS[r.fromState] || r.fromState) + ' إلى ' : '') +
      (r.toStateAr || HEALTH_LABELS[r.toState] || r.toState) +
      ' — ' + fmtWhen(r.at)))
    box.append(row)
  }
}

function renderDiagnosticLogs(data) {
  const box = $('#diagnostic-logs')
  if (!clearEl(box)) return
  const rows = (data.diagnosticLogs || []).filter(
    (r) => statusSource === 'all' || r.source === statusSource)
  if (!rows.length) {
    box.append(el('p', 'muted', 'لسه مفيش أخطاء مسجلة في سجل التشخيص.'))
    return
  }
  for (const r of rows) {
    const row = el('div', 'backup-row')
    const parts = [
      (PLATFORM_LABELS[r.platform] || r.platform) + ' (' +
        (SOURCE_LABELS[r.source] || r.source) + ')',
      r.kind === 'download' ? 'تنزيل' : 'تحليل',
      r.labelAr || r.code,
      fmtWhen(r.at),
    ]
    if (r.httpStatus) parts.push('HTTP ' + fmtNum(r.httpStatus))
    if (r.latencyMs != null) parts.push(fmtMs(r.latencyMs))
    row.append(el('span', null, parts.join(' · ')))
    box.append(row)
  }
}

async function loadStats() {
  const statusEl = $('#stats-status')
  const statusStatusEl = $('#status-status')
  statusEl.textContent = 'جاري التحميل…'
  statusEl.className = ''
  try {
    const data = await api('/api/admin/stats?days=' + statsDays)
    if (data.csrf) csrf = data.csrf
    lastStatsData = data
    renderStats(data)
    renderPlatformStatus(data)
    statsLoaded = true
    statusEl.textContent = 'آخر تحديث: ' + fmtWhen(data.generatedAt)
    statusStatusEl.textContent = 'آخر تحديث: ' + fmtWhen(data.generatedAt)
    statusStatusEl.className = ''
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    statusEl.textContent = e.message
    statusEl.className = 'err'
    statusStatusEl.textContent = e.message
    statusStatusEl.className = 'err'
  }
}

function initStats() {
  document.querySelectorAll('.stats-source').forEach((btn) => {
    btn.onclick = () => {
      statsSource = btn.getAttribute('data-source') || 'all'
      document.querySelectorAll('.stats-source').forEach((b) =>
        b.classList.toggle('is-active', b === btn))
      if (lastStatsData) renderStats(lastStatsData)
    }
  })
  document.querySelectorAll('.status-source').forEach((btn) => {
    btn.onclick = () => {
      statusSource = 'web'
      document.querySelectorAll('.status-source').forEach((b) =>
        b.classList.toggle('is-active', b === btn))
      if (lastStatsData) renderPlatformStatus(lastStatsData)
    }
  })
  document.querySelectorAll('.stats-days').forEach((btn) => {
    btn.onclick = () => {
      statsDays = Number(btn.getAttribute('data-days')) || 7
      document.querySelectorAll('.stats-days').forEach((b) =>
        b.classList.toggle('is-active', b === btn))
      loadStats()
    }
  })
  $('#stats-refresh').onclick = loadStats
  $('#status-refresh').onclick = loadStats
}

/* ---------------------------------------------------------- account security */

let securityLoaded = false

function secStatus(text, kind) {
  const s = $('#security-status')
  s.textContent = text
  s.className = kind || ''
}

function renderSecurity(data) {
  const meta = []
  if (data.lastLoginAt) meta.push('آخر تسجيل دخول ناجح: ' + fmtWhen(data.lastLoginAt))
  if (data.passwordChangedAt) {
    meta.push('آخر تغيير لكلمة السر: ' + fmtWhen(data.passwordChangedAt))
  }
  const pwMeta = $('#security-password-meta')
  if (pwMeta) pwMeta.textContent = meta.join(' · ')
  const hashMeta = $('#security-hash-meta')
  if (hashMeta && data.passwordHash) {
    const h = data.passwordHash
    hashMeta.textContent = h.upgradePending
      ? 'تشفير كلمة السر: ' + h.algorithm + ' ×' + fmtNum(h.iterations) +
        ' — محمية، والترقية لـ×' + fmtNum(h.targetIterations) +
        ' مجدولة تلقائيًا عند تسجيل الخروج والدخول من جديد، من غير ما تغيّر كلمة السر. جلستك المفتوحة الحالية ما بتفعّلش الترقية، وده طبيعي ومش خطر.'
      : 'تشفير كلمة السر: ' + h.algorithm + ' ×' + fmtNum(h.iterations) +
        ' — ده المعيار القوي الحالي.'
  }

  const list = $('#sessions-list')
  clearEl(list)
  if (!data.sessions.length) {
    if (list) list.append(el('p', 'muted', 'مفيش جلسات مفتوحة.'))
  }
  for (const sess of data.sessions) {
    const row = el('div', 'backup-row')
    const info = el('span', null,
      (sess.current ? 'جلستك الحالية' : 'جلسة مفتوحة') +
      ' · بدأت ' + fmtWhen(sess.createdAt) +
      ' · آخر نشاط ' + fmtWhen(sess.lastSeenAt) +
      ' · تنتهي ' + fmtWhen(sess.expiresAt))
    row.append(info)
    if (!sess.current) {
      const btn = el('button', 'btn-ghost', 'قفل الجلسة')
      btn.type = 'button'
      btn.onclick = async () => {
        if (!confirm('قفل الجلسة دي؟ اللي مسجل بيها هيخرج فورًا.')) return
        btn.disabled = true
        try {
          await api('/api/admin/security/sessions/close',
            { method: 'POST', body: { ref: sess.ref } })
          secStatus('اتقفلت الجلسة.', 'ok')
          loadSecurity()
        } catch (e) {
          if (e.status === 401) { show('login-view'); return }
          secStatus(e.message, 'err')
          btn.disabled = false
        }
      }
      row.append(btn)
    }
    if (list) list.append(row)
  }
  const closeOthers = $('#sessions-close-others')
  if (closeOthers) closeOthers.disabled =
    !data.sessions.some((sess) => !sess.current)

  const lock = data.lockout || {}
  const lockEl = $('#lockout-state')
  if (lockEl) lockEl.textContent = lock.locked
    ? 'الدخول مقفول مؤقتًا بعد ' + fmtNum(lock.fails) +
      ' محاولات فاشلة. القفل بيترفع لوحده بعد ربع ساعة من آخر محاولة.'
    : 'حالة القفل: مفيش قفل شغال. المحاولات الفاشلة الحالية: ' +
      fmtNum(lock.fails || 0) + ' من ' + fmtNum(lock.threshold || 5) +
      ' (القفل ربع ساعة بعدها).'

  const failed = $('#failed-logins-list')
  clearEl(failed)
  if (!data.failedLogins.length) {
    if (failed) failed.append(el('p', 'muted', 'مفيش محاولات دخول فاشلة متسجلة.'))
  } else {
    for (const ts of data.failedLogins.slice(0, 20)) {
      if (failed) failed.append(el('p', 'status-line', 'محاولة فاشلة: ' + fmtWhen(ts)))
    }
    if (data.failedLogins.length > 20) {
      if (failed) failed.append(el('p', 'muted',
        'و' + fmtNum(data.failedLogins.length - 20) + ' محاولة أقدم من كده.'))
    }
  }
}

async function loadSecurity() {
  secStatus('جاري التحميل…', '')
  try {
    const data = await api('/api/admin/security')
    if (data.csrf) csrf = data.csrf
    renderSecurity(data)
    securityLoaded = true
    secStatus('', '')
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    secStatus(e.message, 'err')
  }
}

function initSecurity() {
  $('#security-refresh').onclick = loadSecurity
  $('#clear-cache-btn').onclick = async () => {
    if (!confirm('حذف الكاش المؤقت؟ هيتمسح تقرير الفحص الأخير ورابط أحدث إصدار المخزن مؤقتًا بس، وهيتبنوا تاني تلقائيًا. المحتوى والجلسات والإعدادات مش هتتلمس.')) return
    const btn = $('#clear-cache-btn')
    btn.disabled = true
    try {
      const data = await api('/api/admin/security/clear-cache', { method: 'POST', body: {} })
      secStatus('اتمسح الكاش المؤقت: ' + fmtNum(data.cleared || 0) + ' عنصر.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      secStatus(e.message, 'err')
    } finally { btn.disabled = false }
  }
  $('#sessions-close-others').onclick = async () => {
    if (!confirm('قفل كل الجلسات التانية؟ جلستك الحالية هتفضل شغالة.')) return
    try {
      const data = await api('/api/admin/security/sessions/close',
        { method: 'POST', body: { allOthers: true } })
      secStatus('اتقفلت ' + fmtNum(data.revokedSessions || 0) + ' جلسة.', 'ok')
      loadSecurity()
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      secStatus(e.message, 'err')
    }
  }
  $('#change-pass-form').onsubmit = async (e) => {
    e.preventDefault()
    const error = $('#change-pass-error')
    const ok = $('#change-pass-ok')
    error.textContent = ''
    ok.textContent = ''
    const current = $('#sec-pass-current').value
    const next = $('#sec-pass-new').value
    const next2 = $('#sec-pass-new2').value
    if (next !== next2) { error.textContent = 'كلمتين السر الجديدتين مش زي بعض.'; return }
    if (next.length < 12) {
      error.textContent = 'كلمة السر الجديدة لازم تكون 12 حرف على الأقل.'
      return
    }
    if (!confirm('تغيير كلمة السر؟ كل الجلسات التانية المفتوحة هتتقفل.')) return
    const btn = $('#change-pass-btn')
    btn.disabled = true
    try {
      const data = await api('/api/admin/security/change-password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      })
      if (data.csrf) csrf = data.csrf
      $('#sec-pass-current').value = ''
      $('#sec-pass-new').value = ''
      $('#sec-pass-new2').value = ''
      ok.textContent = 'اتغيرت كلمة السر. اتقفلت ' +
        fmtNum(data.revokedSessions || 0) + ' جلسة تانية، وجلستك الحالية شغالة.'
      loadSecurity()
    } catch (err) {
      if (err.status === 401 && err.message.includes('تسجل دخول')) {
        show('login-view')
        return
      }
      error.textContent = err.message
    } finally {
      btn.disabled = false
    }
  }
}


/* ---------------------------------------------------------- announcement scheduling */

/* Schedule times are entered as Africa/Cairo wall time and stored as
 * epoch ms; the server evaluates the window in /api/content. */
function cairoOffsetMs(epochMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Cairo', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(epochMs))
  const p = {}
  for (const part of parts) p[part.type] = Number(part.value)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(epochMs / 1000) * 1000
}
/* "2026-12-16T18:30" (Cairo wall) -> epoch ms */
function cairoWallToEpoch(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '')
  if (!m) return null
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  // Two passes so DST edges resolve with the offset at the target time.
  let epoch = asUtc - cairoOffsetMs(asUtc)
  epoch = asUtc - cairoOffsetMs(epoch)
  return epoch
}
/* epoch ms -> "2026-12-16T18:30" (Cairo wall, for datetime-local) */
function epochToCairoWall(epochMs) {
  if (typeof epochMs !== 'number') return ''
  const d = new Date(epochMs + cairoOffsetMs(epochMs))
  const pad = (n) => String(n).padStart(2, '0')
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' +
    pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes())
}
function fmtCairo(epochMs) {
  return new Date(epochMs).toLocaleString('ar-EG', {
    timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short',
  }) + ' (توقيت القاهرة)'
}
function announcementEffectiveNow(a) {
  if (!a || a.enabled !== true) return false
  const now = Date.now()
  if (typeof a.startAt === 'number' && now < a.startAt) return false
  if (typeof a.endAt === 'number' && now >= a.endAt) return false
  return true
}

function renderAnnouncementSchedule() {
  const start = $('#ann-start')
  const end = $('#ann-end')
  const state = $('#ann-schedule-state')
  if (!start || !draft) return
  const a = draft.announcement || {}
  start.value = epochToCairoWall(a.startAt)
  end.value = epochToCairoWall(a.endAt)
  const now = Date.now()
  let text
  let on = false
  if (a.enabled !== true) {
    text = 'الشريط مقفول بزر «إظهار شريط الإعلان»، فمش هيظهر حتى لو في جدولة.'
    if (a.startAt || a.endAt) {
      text += ' الجدولة المحفوظة: ' +
        (a.startAt ? 'من ' + fmtCairo(a.startAt) : 'من دلوقتي') +
        (a.endAt ? ' لحد ' + fmtCairo(a.endAt) : ' من غير نهاية') + '.'
    }
  } else if (typeof a.startAt === 'number' && now < a.startAt) {
    text = 'هيظهر من ' + fmtCairo(a.startAt) +
      (a.endAt ? ' لحد ' + fmtCairo(a.endAt) : ' ويستمر بعد كده') + '.'
  } else if (typeof a.endAt === 'number' && now >= a.endAt) {
    text = 'انتهت الجدولة في ' + fmtCairo(a.endAt) +
      '، فالشريط مخفي دلوقتي. امسح الجدولة أو عدّل الوقت عشان يظهر تاني.'
  } else if (a.startAt || a.endAt) {
    on = true
    text = 'شغال دلوقتي' +
      (a.endAt ? ' وهيختفي بعد ' + fmtCairo(a.endAt) : '') + '.'
  } else {
    on = true
    text = 'شغال دلوقتي من غير جدولة (بيظهر طول ما الزر مفعّل).'
  }
  state.textContent = text
  state.className = 'ann-state' + (on ? ' on' : '')
}

function initAnnouncementSchedule() {
  const onChange = () => {
    if (!draft) return
    draft.announcement.startAt = cairoWallToEpoch($('#ann-start').value)
    draft.announcement.endAt = cairoWallToEpoch($('#ann-end').value)
    renderAnnouncementSchedule()
    setStatus('في تعديلات لسه ما اتحفظتش.', '')
  }
  $('#ann-start').onchange = onChange
  $('#ann-end').onchange = onChange
  $('#ann-schedule-clear').onclick = () => {
    if (!draft) return
    draft.announcement.startAt = null
    draft.announcement.endAt = null
    renderAnnouncementSchedule()
    setStatus('اتمسحت الجدولة في المحرر. دوس حفظ ونشر عشان تسري.', '')
  }
  // The enabled toggle also changes the effective state line.
  const toggle = document.querySelector('[data-path="announcement.enabled"]')
  if (toggle) {
    const prev = toggle.oninput
    toggle.addEventListener('change', () => renderAnnouncementSchedule())
    void prev
  }
}

/* ---------------------------------------------------------- SEO editing */

const SEO_PAGE_LABELS = {
  home: 'الصفحة الرئيسية', instagram: 'صفحة إنستجرام',
  facebook: 'صفحة فيسبوك', x: 'صفحة إكس', pinterest: 'صفحة بينترست',
  threads: 'صفحة ثريدز', tiktok: 'صفحة تيك توك', youtube: 'صفحة يوتيوب',
  snapchat: 'صفحة سناب شات', privacy: 'سياسة الخصوصية',
  terms: 'شروط الاستخدام',
}
let seoLoaded = false
let seoOverrides = {}
let seoDefaults = {}
let seoDraft = {}
let currentSeoPage = 'home'

function seoStatus(text, kind) {
  const s = $('#seo-status')
  s.textContent = text
  s.className = kind || ''
}

function renderSeoCounters() {
  const titleLen = $('#seo-title').value.trim().length
  const descLen = $('#seo-description').value.trim().length
  const tc = $('#seo-title-counter')
  tc.textContent = fmtNum(titleLen) + ' / ' + fmtNum(60) + ' حرف' +
    (titleLen > 60 ? ' — أطول من المفضل، ممكن يتقص في جوجل.' : '')
  tc.className = 'seo-counter' + (titleLen > 60 ? ' warn' : '')
  const dc = $('#seo-desc-counter')
  dc.textContent = fmtNum(descLen) + ' / ' + fmtNum(160) + ' حرف' +
    (descLen > 160 ? ' — أطول من المفضل، ممكن يتقص في جوجل.' : '')
  dc.className = 'seo-counter' + (descLen > 160 ? ' warn' : '')
}

function renderSeoEditor() {
  const select = $('#seo-page-select')
  if (!select.options.length) {
    for (const [id, label] of Object.entries(SEO_PAGE_LABELS)) {
      const opt = document.createElement('option')
      opt.value = id
      opt.textContent = label
      select.append(opt)
    }
    select.onchange = () => {
      stashSeoPage()
      currentSeoPage = select.value
      renderSeoEditor()
    }
  }
  select.value = currentSeoPage
  const def = seoDefaults[currentSeoPage] || { title: '', description: '' }
  const cur = seoDraft[currentSeoPage] || {}
  $('#seo-title').value = cur.title != null ? cur.title : def.title
  $('#seo-description').value =
    cur.description != null ? cur.description : def.description
  const edited = seoOverrides[currentSeoPage] &&
    (seoOverrides[currentSeoPage].title || seoOverrides[currentSeoPage].description)
  $('#seo-default-note').textContent = edited
    ? 'الصفحة دي ليها عنوان/وصف معدل محفوظ. الافتراضي: «' + def.title + '»'
    : 'الصفحة دي على العنوان والوصف الافتراضيين.'
  renderSeoCounters()
}

function stashSeoPage() {
  const def = seoDefaults[currentSeoPage] || { title: '', description: '' }
  const title = $('#seo-title').value.trim()
  const description = $('#seo-description').value.trim()
  const entry = {}
  if (title && title !== def.title) entry.title = title
  if (description && description !== def.description) entry.description = description
  if (Object.keys(entry).length) seoDraft[currentSeoPage] = entry
  else delete seoDraft[currentSeoPage]
}

async function loadSeo() {
  seoStatus('جاري التحميل…', '')
  try {
    const data = await api('/api/admin/seo')
    if (data.csrf) csrf = data.csrf
    seoOverrides = data.seo || {}
    seoDefaults = data.defaults || {}
    seoDraft = clone(seoOverrides)
    seoLoaded = true
    renderSeoEditor()
    seoStatus('', '')
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    seoStatus(e.message, 'err')
  }
}

function initSeo() {
  $('#seo-title').oninput = renderSeoCounters
  $('#seo-description').oninput = renderSeoCounters
  $('#seo-reset').onclick = () => {
    const def = seoDefaults[currentSeoPage]
    if (!def) return
    $('#seo-title').value = def.title
    $('#seo-description').value = def.description
    delete seoDraft[currentSeoPage]
    renderSeoCounters()
    seoStatus('اتعينت الصفحة للافتراضي في المحرر. دوس «حفظ SEO» عشان يسري.', '')
  }
  $('#seo-save').onclick = async () => {
    stashSeoPage()
    const btn = $('#seo-save')
    btn.disabled = true
    seoStatus('جاري الحفظ…', '')
    try {
      const data = await api('/api/admin/seo',
        { method: 'POST', body: { seo: seoDraft } })
      seoOverrides = data.seo || {}
      seoDraft = clone(seoOverrides)
      renderSeoEditor()
      seoStatus('اتحفظ SEO واتنشر على الصفحات.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      seoStatus(e.message, 'err')
    } finally {
      btn.disabled = false
    }
  }
}

/* ---------------------------------------------------------- alerts center */
/* «مركز التنبيهات»: unified classified list (platform failures web/app,
 * crash reports, sent app announcement, system notices) with type +
 * severity + read-state filters, text search, mark-read, and
 * clear-read / clear-all / clear-one — every clear asks for
 * confirmation first and is a soft dismiss server-side (no hard
 * delete). Rendering is textContent-only, like the rest of the dash. */

let alertsLoaded = false
let alertsData = null
let alertsCat = 'all'

const ALERT_CAT_LABELS = {
  web: 'الموقع', app: 'التطبيق', system: 'النظام',
  error: 'خطأ', announcement: 'إعلان',
}
const ALERT_SEVERITY_LABELS = {
  critical: 'حرجة', high: 'عالية', medium: 'متوسطة', low: 'منخفضة',
}
const ALERT_KIND_LABELS = {
  platform: 'تنبيه منصة', crash: 'تقرير عطل',
  announcement: 'إشعار مرسل', system: 'تنبيه نظام',
}

function updateAlertsBadge(data) {
  const unread = (data && data.unreadCount) || 0
  const active = (data && data.activeCount) || 0
  const badge = $('#alerts-badge')
  if (badge) {
    badge.hidden = !unread
    badge.textContent = unread ? fmtNum(unread) : ''
    badge.setAttribute('aria-label',
      unread ? `${fmtNum(unread)} تنبيه غير مقروء` : '')
  }
  const chip = $('#alerts-unread-chip')
  if (chip) {
    chip.hidden = !unread
    chip.textContent = unread ? `${fmtNum(unread)} غير مقروء` : ''
  }
  const summary = $('#alerts-summary')
  if (summary && data) {
    summary.replaceChildren(
      el('span', 'alerts-chip is-unread', `غير مقروء: ${fmtNum(unread)}`),
      el('span', 'alerts-chip', `شغالة دلوقتي: ${fmtNum(active)}`),
      el('span', 'alerts-chip', `مقروء: ${fmtNum(data.readCount || 0)}`),
      el('span', 'alerts-chip', `الكل: ${fmtNum(data.totalCount || 0)}`),
      el('span', 'alerts-chip' + ((data.earlyWarnings || []).length ? ' is-unread' : ''),
        `إنذار مبكر: ${fmtNum((data.earlyWarnings || []).length)}`),
    )
  }
}

function fmtRelative(ts) {
  if (!ts) return ''
  const diff = Date.now() - ts
  if (diff < 60000) return 'دلوقتي'
  const mins = Math.floor(diff / 60000)
  if (mins < 60) return `منذ ${fmtNum(mins)} دقيقة`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `منذ ${fmtNum(hours)} ساعة`
  const days = Math.floor(hours / 24)
  return `منذ ${fmtNum(days)} يوم`
}

function alertsStatus(text, kind) {
  const status = $('#alerts-status')
  if (!status) return
  status.textContent = text
  status.className = kind || ''
}

async function alertAction(body, okText) {
  try {
    const data = await api('/api/admin/alerts/action', { method: 'POST', body })
    renderAlerts(data)
    alertsLoaded = true
    if (okText) alertsStatus(okText, 'ok')
    return true
  } catch (e) {
    if (e.status === 401) { show('login-view'); return false }
    alertsStatus(e.message, 'err')
    return false
  }
}

/* Confirmation before ANY clear: custom dialog, focus starts on
 * «إلغاء» (the safe choice), Esc cancels, focus returns afterwards. */
let alertsConfirmResolve = null
let alertsConfirmReturnFocus = null
function confirmAlertClear(bodyText) {
  return new Promise((resolve) => {
    alertsConfirmResolve = resolve
    alertsConfirmReturnFocus = document.activeElement
    $('#alerts-confirm-body').textContent = bodyText
    $('#alerts-confirm').hidden = false
    $('#alerts-confirm-no').focus()
  })
}
function closeAlertConfirm(answer) {
  $('#alerts-confirm').hidden = true
  const resolve = alertsConfirmResolve
  alertsConfirmResolve = null
  if (alertsConfirmReturnFocus && alertsConfirmReturnFocus.focus) {
    alertsConfirmReturnFocus.focus()
  }
  alertsConfirmReturnFocus = null
  if (resolve) resolve(answer)
}

function alertItemRow(item) {
  const row = el('article',
    'alert-row alert-item sev-' + item.severity +
    (item.active ? ' is-active' : '') + (item.read ? ' is-read' : ' is-unread'))
  const head = el('div', 'stat-row-head')
  const title = el('strong', '', item.title)
  head.append(title)
  if (!item.read) head.append(el('span', 'alerts-dot', 'غير مقروء'))
  head.append(el('span', 'state-pill sev-pill-' + item.severity,
    'خطورة ' + (ALERT_SEVERITY_LABELS[item.severity] || item.severity)))
  for (const cat of item.categories || []) {
    head.append(el('span', 'state-pill', ALERT_CAT_LABELS[cat] || cat))
  }
  head.append(el('span', 'state-pill state-unknown',
    ALERT_KIND_LABELS[item.kind] || item.kind))
  if (item.active) head.append(el('span', 'state-pill state-down', 'شغال دلوقتي'))
  row.append(head)
  if (item.body) row.append(el('p', 'status-line', item.body))
  row.append(el('p', 'status-line alerts-time',
    item.at
      ? `الوقت: ${fmtWhen(item.at)} (${fmtRelative(item.at)})` +
        (item.resolvedAt ? ` • اتقفل: ${fmtWhen(item.resolvedAt)}` : '')
      : 'الوقت: تنبيه قائم من غير وقت بداية'))
  const details = el('details', 'alerts-details')
  details.append(el('summary', '', 'تفاصيل التنبيه'))
  for (const line of item.details || []) {
    details.append(el('p', 'status-line', line))
  }
  details.append(el('p', 'status-line',
    `الحالة: ${item.read ? 'مقروء' : 'غير مقروء'} • التصنيف: ` +
    (item.categories || []).map((c) => ALERT_CAT_LABELS[c] || c).join(' + ')))
  row.append(details)
  const actions = el('div', 'alerts-item-actions')
  const readBtn = el('button', 'btn-ghost alerts-small',
    item.read ? 'إعادة كغير مقروء' : 'تحديد كمقروء')
  readBtn.type = 'button'
  readBtn.onclick = () => alertAction(
    { action: item.read ? 'unread' : 'read', ids: [item.id] },
    item.read ? 'رجع التنبيه كغير مقروء.' : 'اتحدد التنبيه كمقروء.')
  const clearBtn = el('button', 'btn-ghost alerts-small alerts-danger', 'مسح التنبيه')
  clearBtn.type = 'button'
  clearBtn.onclick = async () => {
    const ok = await confirmAlertClear(
      `هتمسح التنبيه ده من المركز؟ «${item.title}»\n` +
      'المسح من المركز بس — البيانات الأصلية مش بتتحذف فعليًا، ' +
      'ولو ده إشعار تطبيق أو وضع صيانة فهو هيفضل شغال زي ما هو.')
    if (!ok) return
    await alertAction({ action: 'clear-one', ids: [item.id] },
      'اتمسح التنبيه من المركز.')
  }
  actions.append(readBtn, clearBtn)
  row.append(actions)
  return row
}

function filteredAlertItems() {
  const items = (alertsData && alertsData.items) || []
  const q = (($('#alerts-search') || {}).value || '').trim().toLowerCase()
  const sev = ($('#alerts-severity') || {}).value || 'all'
  const readFilter = ($('#alerts-read-filter') || {}).value || 'all'
  return items.filter((item) => {
    if (alertsCat !== 'all' && !(item.categories || []).includes(alertsCat)) return false
    if (sev !== 'all' && item.severity !== sev) return false
    if (readFilter === 'unread' && item.read) return false
    if (readFilter === 'read' && !item.read) return false
    if (q) {
      const haystack = [
        item.title, item.body, ...(item.details || []),
        ...(item.categories || []).map((c) => ALERT_CAT_LABELS[c] || c),
        ALERT_SEVERITY_LABELS[item.severity] || '',
        ALERT_KIND_LABELS[item.kind] || '',
      ].join(' ').toLowerCase()
      if (!haystack.includes(q)) return false
    }
    return true
  })
}

function renderEarlyWarnings(data) {
  const box = $('#early-warnings')
  if (!clearEl(box)) return
  const warnings = Array.isArray(data && data.earlyWarnings)
    ? data.earlyWarnings : []
  if (!warnings.length) return
  const section = el('section', 'early-warnings')
  section.append(el('h3', 'stats-subtitle', 'إنذار مبكر لمحركات الاستخراج'))
  section.append(el('p', 'muted',
    'إشارات تجميعية من آخر 24 ساعة، من غير روابط أو بيانات زوار.'))
  for (const warning of warnings) {
    const row = el('article', 'alert-row early-warning is-' +
      (warning.level === 'warning' ? 'warning' : 'watch'))
    const head = el('div', 'stat-row-head')
    head.append(el('strong', '',
      `${warning.platformAr || warning.platform || 'منصة'} — ${warning.sourceAr || ''}`))
    head.append(el('span', 'state-pill ' +
      (warning.level === 'warning' ? 'state-down' : 'state-degraded'),
      warning.level === 'warning' ? 'تحذير' : 'مراقبة'))
    row.append(head)
    for (const reason of warning.reasonsAr || []) {
      row.append(el('p', 'status-line', reason))
    }
    section.append(row)
  }
  box.append(section)
}

function renderAlerts(data) {
  alertsData = data
  updateAlertsBadge(data)
  renderEarlyWarnings(data)
  const thresholdEl = $('#alerts-threshold')
  if (thresholdEl) thresholdEl.value = data.threshold || 5
  const box = $('#alerts-list')
  if (!clearEl(box)) return
  const all = data.items || []
  const shown = filteredAlertItems()
  if (!all.length) {
    const empty = el('div', 'alerts-empty')
    empty.append(el('strong', '', 'مفيش تنبيهات خالص 🎉'))
    empty.append(el('p', 'muted',
      'مركز التنبيهات فاضي: مفيش تنبيهات فشل منصات ولا تقارير أعطال ' +
      'ولا إشعارات مرسلة ولا تنبيهات نظام ظاهرة دلوقتي.'))
    box.append(empty)
    return
  }
  if (!shown.length) {
    const empty = el('div', 'alerts-empty')
    empty.append(el('strong', '', 'مفيش تنبيهات مطابقة للفلترة أو البحث'))
    empty.append(el('p', 'muted',
      `في ${fmtNum(all.length)} تنبيه في المركز، بس ولا واحد مطابق ` +
      'للنوع/الخطورة/حالة القراءة/نص البحث الحالي.'))
    const reset = el('button', 'btn-ghost', 'إعادة تعيين الفلاتر والبحث')
    reset.type = 'button'
    reset.onclick = () => {
      $('#alerts-search').value = ''
      $('#alerts-severity').value = 'all'
      $('#alerts-read-filter').value = 'all'
      alertsCat = 'all'
      document.querySelectorAll('[data-alert-cat]').forEach((b) =>
        b.classList.toggle('is-active', b.getAttribute('data-alert-cat') === 'all'))
      renderAlerts(alertsData)
    }
    empty.append(reset)
    box.append(empty)
    return
  }
  box.append(el('p', 'muted alerts-shown',
    `ظاهر ${fmtNum(shown.length)} من ${fmtNum(all.length)} تنبيه.`))
  for (const item of shown) box.append(alertItemRow(item))
}

async function loadAlerts() {
  alertsStatus('جاري التحميل…', '')
  try {
    const data = await api('/api/admin/alerts')
    if (data.csrf) csrf = data.csrf
    renderAlerts(data)
    alertsLoaded = true
    alertsStatus('', '')
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    alertsStatus(e.message, 'err')
  }
}

function initAlerts() {
  $('#alerts-refresh').onclick = loadAlerts
  document.querySelectorAll('[data-alert-cat]').forEach((btn) => {
    btn.onclick = () => {
      alertsCat = btn.getAttribute('data-alert-cat')
      document.querySelectorAll('[data-alert-cat]').forEach((b) =>
        b.classList.toggle('is-active', b === btn))
      if (alertsData) renderAlerts(alertsData)
    }
  })
  for (const id of ['#alerts-search', '#alerts-severity', '#alerts-read-filter']) {
    $(id).addEventListener('input', () => { if (alertsData) renderAlerts(alertsData) })
    $(id).addEventListener('change', () => { if (alertsData) renderAlerts(alertsData) })
  }
  $('#alerts-read-all').onclick = async () => {
    if (!alertsData || !alertsData.unreadCount) {
      alertsStatus('مفيش تنبيهات غير مقروءة أصلًا.', '')
      return
    }
    await alertAction({ action: 'read-all' }, 'اتحددت كل التنبيهات كمقروءة.')
  }
  $('#alerts-clear-read').onclick = async () => {
    const count = (alertsData && alertsData.readCount) || 0
    if (!count) { alertsStatus('مفيش تنبيهات مقروءة عشان تتمسح.', ''); return }
    const ok = await confirmAlertClear(
      `هتمسح ${fmtNum(count)} تنبيه مقروء من المركز؟\n` +
      'المسح من المركز بس — البيانات الأصلية مش بتتحذف فعليًا، ' +
      'والتنبيهات غير المقروءة هتفضل زي ما هي.')
    if (!ok) return
    await alertAction({ action: 'clear-read' }, 'اتمسحت التنبيهات المقروءة من المركز.')
  }
  $('#alerts-clear-all').onclick = async () => {
    const count = (alertsData && alertsData.totalCount) || 0
    if (!count) { alertsStatus('مركز التنبيهات فاضي أصلًا.', ''); return }
    const ok = await confirmAlertClear(
      `هتمسح كل التنبيهات (${fmtNum(count)}) من المركز، مقروء وغير مقروء؟\n` +
      'المسح من المركز بس — البيانات الأصلية مش بتتحذف فعليًا، ' +
      'وإشعار التطبيق ووضع الصيانة هيفضلوا زي ما هما. ' +
      'أي تنبيه فشل جديد هيظهر بعد كده عادي.')
    if (!ok) return
    await alertAction({ action: 'clear-all' }, 'اتمسحت كل التنبيهات من المركز.')
  }
  $('#alerts-confirm-yes').onclick = () => closeAlertConfirm(true)
  $('#alerts-confirm-no').onclick = () => closeAlertConfirm(false)
  $('#alerts-confirm').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeAlertConfirm(false) }
  })
  $('#alerts-threshold-save').onclick = async () => {
    const threshold = Number($('#alerts-threshold').value)
    if (!Number.isInteger(threshold) || threshold < 2 || threshold > 50) {
      alertsStatus('حد التنبيه لازم يكون رقم صحيح من 2 لـ 50.', 'err')
      return
    }
    try {
      const data = await api('/api/admin/alerts/config', {
        method: 'POST', body: { threshold },
      })
      renderAlerts(data)
      alertsStatus('اتحفظ حد التنبيه.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      alertsStatus(e.message, 'err')
    }
  }
}

/* ---------------------------------------------------------- maintenance */

let maintenanceLoaded = false
let maintenanceWasEnabled = false

function maintStatus(text, kind) {
  const s = $('#maint-status')
  s.textContent = text
  s.className = kind || ''
}

function renderMaintenancePreview() {
  $('#maint-pv-message').textContent = $('#maint-message').value.trim() ||
    'الموقع في صيانة مؤقتة دلوقتي. هنرجع قريب، شكرًا لصبرك.'
}

function renderMaintenanceState(maint) {
  maintenanceWasEnabled = maint?.enabled === true
  const state = $('#maint-state')
  state.textContent = maintenanceWasEnabled
    ? 'وضع الصيانة شغال دلوقتي: الموقع مقفول للزوار، والداشبورد دي مفتوحة عشان تقدر تقفله.'
    : 'وضع الصيانة مقفول: الموقع شغال للزوار عادي.'
  state.className = 'ann-state' + (maintenanceWasEnabled ? ' maint-on' : '')
  $('#maint-enabled').checked = maintenanceWasEnabled
  $('#maint-message').value = maint?.message || ''
  renderMaintenancePreview()
}

async function loadMaintenance() {
  try {
    const data = await api('/api/admin/maintenance')
    if (data.csrf) csrf = data.csrf
    renderMaintenanceState(data.maintenance)
    maintenanceLoaded = true
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    $('#maint-state').textContent = 'تعذر تحميل حالة الصيانة. حدّث الصفحة وجرّب تاني.'
  }
}

function initMaintenance() {
  $('#maint-message').oninput = renderMaintenancePreview
  $('#maint-save').onclick = async () => {
    const enabled = $('#maint-enabled').checked
    if (enabled && !maintenanceWasEnabled &&
        !confirm('تفعيل وضع الصيانة هيقفل الموقع للزوار فورًا ويوقف التحليل والتنزيل من الموقع. الداشبورد هتفضل مفتوحة. متأكد؟')) {
      return
    }
    const btn = $('#maint-save')
    btn.disabled = true
    maintStatus('جاري الحفظ…', '')
    try {
      const data = await api('/api/admin/maintenance', {
        method: 'POST',
        body: { enabled, message: $('#maint-message').value.trim() },
      })
      renderMaintenanceState(data.maintenance)
      maintStatus(enabled
        ? 'اتفعّل وضع الصيانة. الموقع مقفول للزوار دلوقتي.'
        : 'اتقفل وضع الصيانة. الموقع رجع شغال للزوار.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      maintStatus(e.message, 'err')
    } finally {
      btn.disabled = false
    }
  }
}

/* ---------------------------------------------------------- winter effects */

let winterLoaded = false

function renderWinterState(winter) {
  const enabled = winter?.enabled !== false
  const state = $('#winter-state')
  state.textContent = enabled
    ? 'التأثيرات الشتوية شغالة دلوقتي: التلج والطاقية والأنوار وتلج الكروت ظاهرين في الموقع.'
    : 'التأثيرات الشتوية مقفولة: الموقع من غير أي زينة شتوية.'
  state.className = 'ann-state' + (enabled ? ' maint-on' : '')
  $('#winter-enabled').checked = enabled
}

async function loadWinter() {
  try {
    const data = await api('/api/admin/winter')
    if (data.csrf) csrf = data.csrf
    renderWinterState(data.winter)
    winterLoaded = true
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    $('#winter-state').textContent = 'تعذر تحميل حالة التأثيرات الشتوية. حدّث الصفحة وجرّب تاني.'
  }
}

function initWinter() {
  $('#winter-enabled').onchange = async () => {
    const enabled = $('#winter-enabled').checked
    const box = $('#winter-enabled')
    box.disabled = true
    const st = $('#winter-status')
    st.textContent = 'جاري الحفظ…'; st.className = ''
    try {
      const data = await api('/api/admin/winter', {
        method: 'POST', body: { enabled },
      })
      renderWinterState(data.winter)
      st.textContent = enabled
        ? 'اتشغّلت التأثيرات الشتوية كلها.'
        : 'اتوقفت التأثيرات الشتوية كلها.'
      st.className = 'ok'
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      box.checked = !enabled
      st.textContent = e.message; st.className = 'err'
    } finally {
      box.disabled = false
    }
  }
}

/* ---------------------------------------------------------- export / import */

let importData = null

function ioStatus(id, text, kind) {
  const s = $(id)
  s.textContent = text
  s.className = kind || ''
}

function importPreviewText(p) {
  const lines = [
    'ملخص الملف قبل الاستيراد:',
    `أسئلة شائعة: ${fmtNum(p.faqCount)} • صفحات منصات وقانونية: ${fmtNum(p.pagesCount)}`,
    `روابط تواصل ممتلئة: ${fmtNum(p.linksSet)} • أيقونات مخفية: ${fmtNum(p.linksHidden)}`,
    `شريط الإعلان: ${p.announcementEnabled ? 'مفعّل' : 'موقوف'}` +
      (p.announcementScheduled ? ' (بجدولة)' : ''),
    `تعديلات SEO: ${fmtNum(p.seoOverrides)} صفحة`,
    p.appAnnouncement
      ? 'إشعار التطبيق: موجود في الملف وهيتحفظ موقوف لحد ما تفعّله بنفسك.'
      : 'إشعار التطبيق: مش موجود في الملف، والحالي هيفضل زي ما هو.',
    'الاستيراد هيبدل المحتوى الحالي، مع نسخة احتياطية تلقائية منه الأول.',
  ]
  return lines.join('\n')
}

function initExportImport() {
  $('#export-btn').onclick = async () => {
    const btn = $('#export-btn')
    btn.disabled = true
    ioStatus('#export-status', 'جاري تجهيز الملف…', '')
    try {
      const data = await api('/api/admin/export', { method: 'POST', body: {} })
      const blob = new Blob([JSON.stringify(data.export, null, 2)],
        { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `vidoza-content-${new Date().toISOString().slice(0, 10)}.json`
      document.body.append(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      ioStatus('#export-status', 'اتنزّل ملف التصدير.', 'ok')
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      ioStatus('#export-status', e.message, 'err')
    } finally {
      btn.disabled = false
    }
  }

  $('#import-file').onchange = async (e) => {
    importData = null
    $('#import-btn').disabled = true
    const preview = $('#import-preview')
    preview.hidden = true
    const file = e.target.files?.[0]
    if (!file) return
    ioStatus('#import-status', 'جاري فحص الملف…', '')
    try {
      if (file.size > 512 * 1024) {
        throw new Error('الملف أكبر من الحد المسموح (512KB).')
      }
      let parsed
      try {
        parsed = JSON.parse(await file.text())
      } catch {
        throw new Error('الملف مش JSON سليم. اختر ملف التصدير زي ما نزل من هنا.')
      }
      const data = await api('/api/admin/import', {
        method: 'POST', body: { data: parsed, dryRun: true },
      })
      importData = parsed
      preview.textContent = importPreviewText(data.preview)
      preview.hidden = false
      $('#import-btn').disabled = false
      ioStatus('#import-status', 'الملف سليم. راجع الملخص ودوس تأكيد الاستيراد.', 'ok')
    } catch (err) {
      if (err.status === 401) { show('login-view'); return }
      ioStatus('#import-status', err.message, 'err')
    }
  }

  $('#import-btn').onclick = async () => {
    if (!importData) return
    if (!confirm('استيراد الملف ده هيبدل محتوى الموقع الحالي (مع نسخة احتياطية تلقائية منه). متأكد؟')) return
    const btn = $('#import-btn')
    btn.disabled = true
    ioStatus('#import-status', 'جاري الاستيراد…', '')
    try {
      const data = await api('/api/admin/import', {
        method: 'POST', body: { data: importData },
      })
      importData = null
      $('#import-file').value = ''
      $('#import-preview').hidden = true
      seoLoaded = false
      await loadDashboard()
      ioStatus('#import-status',
        'اتستورد المحتوى واتنشر. النسخة الاحتياطية من اللي قبله موجودة في «النسخ الاحتياطية».', 'ok')
      return data
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      ioStatus('#import-status', e.message, 'err')
      btn.disabled = false
    }
  }
}


/* ---------------------------------------------------------- password eye */


/* ---------------------------------------------------------- change log */

let changelogLoaded = false

function renderChangeLog(entries) {
  const box = $('#changelog-list')
  if (!clearEl(box)) return
  if (!entries.length) {
    box.append(el('p', 'muted',
      'لسه مفيش تغييرات متسجلة. أول حفظ أو إرسال أو تعديل من الداشبورد هيظهر هنا.'))
    return
  }
  for (const e of entries) {
    const row = el('div', 'alert-row')
    const head = el('div', 'stat-row-head')
    head.append(el('strong', '', e.section),
      el('span', 'state-pill state-unknown', fmtWhen(e.at)))
    row.append(head)
    row.append(el('p', 'status-line', e.summary))
    box.append(row)
  }
}

async function loadChangeLog() {
  const status = $('#changelog-status')
  status.textContent = 'جاري التحميل…'
  status.className = ''
  try {
    const data = await api('/api/admin/changelog')
    if (data.csrf) csrf = data.csrf
    renderChangeLog(data.entries || [])
    changelogLoaded = true
    status.textContent = ''
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    status.textContent = e.message
    status.className = 'err'
  }
}

function initChangeLog() {
  $('#changelog-refresh').onclick = loadChangeLog
}

/* ---------------------------------------------------------- diagnostics */

let diagnosticsLoaded = false
const DIAG_LABELS = {
  ok: ['سليم', 'state-ok'], warn: ['تحذير', 'state-warning'],
  fail: ['فشل', 'state-down'], info: ['معلومة', 'state-unknown'],
}

function renderDiagnostics(report) {
  const summary = $('#diagnostics-summary')
  const box = $('#diagnostics-list')
  if (!clearEl(box)) return
  if (!report) {
    if (summary) summary.hidden = true
    box.append(el('p', 'muted',
      'لسه ما اتشغّلش فحص. دوس «تشغيل الفحص دلوقتي» عشان تشوف تقرير سلامة النظام.'))
    return
  }
  const s = report.summary || {}
  if (summary) {
    summary.hidden = false
    summary.textContent =
      `آخر فحص: ${fmtWhen(report.ranAt)} — سليم ${fmtNum(s.ok)}، ` +
      `تحذير ${fmtNum(s.warn)}، فشل ${fmtNum(s.fail)}، معلومة ${fmtNum(s.info)}.`
    summary.className = 'ann-state' + (s.fail ? ' maint-on' : s.warn ? '' : ' on')
  }
  for (const c of report.checks || []) {
    const [label, cls] = DIAG_LABELS[c.status] || DIAG_LABELS.info
    const card = el('div', 'status-card')
    const head = el('div', 'status-card-head')
    head.append(el('strong', '', c.label),
      el('span', 'state-pill ' + cls, label))
    card.append(head)
    card.append(el('p', 'status-line', c.detail))
    if (typeof c.ms === 'number') {
      card.append(el('p', 'status-line', 'زمن الفحص: ' + fmtNum(c.ms) + ' مللي ثانية'))
    }
    box.append(card)
  }
}

async function loadDiagnostics() {
  const status = $('#diagnostics-status')
  status.textContent = 'جاري التحميل…'
  status.className = ''
  try {
    const data = await api('/api/admin/diagnostics')
    if (data.csrf) csrf = data.csrf
    renderDiagnostics(data.report)
    diagnosticsLoaded = true
    status.textContent = ''
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    status.textContent = e.message
    status.className = 'err'
  }
}

function initDiagnostics() {
  $('#diagnostics-run').onclick = async () => {
    const btn = $('#diagnostics-run')
    const status = $('#diagnostics-status')
    btn.disabled = true
    status.textContent = 'جاري فحص مكونات النظام…'
    status.className = ''
    try {
      const data = await api('/api/admin/diagnostics', { method: 'POST', body: {} })
      renderDiagnostics(data.report)
      diagnosticsLoaded = true
      status.textContent = 'خلص الفحص.'
      status.className = 'ok'
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      status.textContent = e.message
      status.className = 'err'
    } finally {
      btn.disabled = false
    }
  }
}

function initEyeToggles() {
  document.querySelectorAll('[data-eye]').forEach((btn) => {
    btn.onclick = () => {
      const input = document.getElementById(btn.getAttribute('data-eye'))
      if (!input) return
      const showPass = input.type === 'password'
      input.type = showPass ? 'text' : 'password'
      btn.setAttribute('aria-pressed', String(showPass))
      btn.setAttribute('aria-label', showPass ? 'إخفاء كلمة السر' : 'إظهار كلمة السر')
      input.focus()
    }
  })
}


/* ---------------------------------------------------------- ad slots */
let adsLoaded = false
let adsDraft = null
const AD_SLOT_LABELS = { 'below-tool': 'تحت أداة التنزيل', 'between-sections': 'بين الأقسام (قبل الأسئلة الشائعة)' }
function renderAds() {
  const box = $('#ads-editor')
  if (!clearEl(box) || !adsDraft) return
  for (const [id, label] of Object.entries(AD_SLOT_LABELS)) {
    const slot = adsDraft[id]
    const wrap = el('div', 'item-card')
    wrap.append(el('h3', null, label))
    const enabled = document.createElement('input'); enabled.type = 'checkbox'; enabled.checked = !!slot.enabled
    enabled.onchange = () => { slot.enabled = enabled.checked }
    const enLabel = el('label', null); enLabel.append(enabled, document.createTextNode(' تفعيل هذا المكان'))
    const source = document.createElement('select')
    for (const [v, t] of [['test', 'إعلان تجريبي (داخلي)'], ['adsense', 'Google AdSense'], ['image', 'صورة ورابط'], ['custom', 'كود إعلان مخصص']]) {
      const o = document.createElement('option'); o.value = v; o.textContent = t; source.append(o)
    }
    source.value = slot.source || 'adsense'
    source.onchange = () => { slot.source = source.value }
    const srcLabel = el('label', null, 'المصدر'); srcLabel.append(source)
    wrap.append(enLabel, srcLabel,
      field('معرف ناشر AdSense (ca-pub-…)', slot.publisherId, (v) => { slot.publisherId = v }, { maxlength: 40 }),
      field('معرف وحدة AdSense (أرقام)', slot.slotId, (v) => { slot.slotId = v }, { maxlength: 40 }),
      field('رابط صورة الإعلان (https)', slot.imageUrl, (v) => { slot.imageUrl = v }, { maxlength: 500 }),
      field('رابط الإعلان عند الضغط (https)', slot.linkUrl, (v) => { slot.linkUrl = v }, { maxlength: 500 }),
      field('نص بديل للصورة', slot.alt, (v) => { slot.alt = v }, { maxlength: 200 }),
      field('كود إعلان مخصص (بيشتغل في إطار معزول)', slot.code, (v) => { slot.code = v }, { rows: 4, maxlength: 8000 }))
    const preview = el('div', 'ann-preview')
    preview.append(el('strong', null, 'معاينة: ' + (slot.enabled ? 'مفعّل' : 'مقفول') + ' — ' + source.options[source.selectedIndex].textContent))
    if (slot.source === 'test') {
      preview.append(el('p', null, 'إعلان تجريبي داخلي بهوية Vidoza، من غير شبكة خارجية أو تتبع. اقفله من «تفعيل هذا المكان» أو بدّل المصدر بإعلان حقيقي.'))
    }
    if (slot.source === 'image' && slot.imageUrl) {
      const img = document.createElement('img'); img.src = slot.imageUrl; img.alt = slot.alt || ''
      img.style.maxWidth = '100%'; img.style.maxHeight = '160px'; preview.append(img)
    }
    wrap.append(preview)
    box.append(wrap)
  }
}
async function loadAds() {
  try {
    const data = await api('/api/admin/ads')
    if (data.csrf) csrf = data.csrf
    adsDraft = data.ads; adsLoaded = true; renderAds()
    const at = $('#ads-txt'); if (at) at.value = data.adsTxt || ''
  } catch (e) {
    if (e.status === 401) { show('login-view'); return }
    const st = $('#ads-status'); if (st) st.textContent = e.message
  }
}
function initAds() {
  $('#ads-save').onclick = async () => {
    const st = $('#ads-status'); const btn = $('#ads-save')
    btn.disabled = true
    try {
      const data = await api('/api/admin/ads', { method: 'POST', body: { ads: adsDraft, adsTxt: ($('#ads-txt')?.value || '') } })
      adsDraft = data.ads; renderAds()
      st.textContent = 'اتحفظت الإعلانات. المفعّل منها هيظهر في الموقع.'
    } catch (e) {
      if (e.status === 401) { show('login-view'); return }
      st.textContent = e.message
    } finally { btn.disabled = false }
  }
}

/* ------------------------------------------------- tab refresh (manual+auto) */
let refreshTimer = null
let editorDirty = false
if (document.addEventListener) document.addEventListener('input', (e) => {
  if (e.target.closest && e.target.closest('.tab-panel')) editorDirty = true
})
function currentTab() {
  return document.querySelector('.tab.is-active')?.getAttribute('data-tab') || 'announcement'
}
function tabLoader(tab) {
  return {
    stats: loadStats, 'platform-status': loadStats, security: loadSecurity,
    seo: loadSeo, alerts: loadAlerts, maintenance: loadMaintenance, winter: loadWinter,
    changelog: loadChangeLog, diagnostics: loadDiagnostics, ads: loadAds,
    preview: async () => renderPreview(),
  }[tab] || (async () => { await loadDashboard(); editorDirty = false })
}
async function refreshCurrentTab(manual) {
  const st = $('#refresh-status'); const btn = $('#refresh-now')
  const editing = document.activeElement &&
    /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)
  if (!manual && (editorDirty || editing)) {
    if (st) st.textContent = 'التحديث التلقائي متوقف أثناء التحرير عشان تعديلاتك ما تضيعش.'
    return
  }
  if (manual && editorDirty &&
      !confirm('في تعديلات لسه ما اتحفظتش. التحديث ممكن يبدلها ببيانات الخادم. أكمل؟')) return
  if (btn) btn.disabled = true
  if (st) st.textContent = 'جاري التحديث…'
  try {
    await tabLoader(currentTab())()
    if (st) st.textContent = 'اتحدث ' + new Date().toLocaleTimeString('ar-EG')
  } catch (e) {
    if (st) st.textContent = 'فشل التحديث: ' + e.message
  } finally { if (btn) btn.disabled = false }
}
function initRefresh() {
  const auto = $('#refresh-auto'); const period = $('#refresh-period')
  try {
    auto.checked = localStorage.getItem('vidoza-refresh-auto') === '1'
    period.value = localStorage.getItem('vidoza-refresh-period') || '30'
  } catch { /* storage unavailable */ }
  const arm = () => {
    clearInterval(refreshTimer); refreshTimer = null
    try {
      localStorage.setItem('vidoza-refresh-auto', auto.checked ? '1' : '0')
      localStorage.setItem('vidoza-refresh-period', period.value)
    } catch { /* ignore */ }
    if (!auto.checked) return
    refreshTimer = setInterval(() => {
      if (document.hidden) return
      refreshCurrentTab(false)
    }, Number(period.value) * 1000)
  }
  $('#refresh-now').onclick = () => refreshCurrentTab(true)
  auto.onchange = arm; period.onchange = arm
  arm()
}

function initTabs() {
  document.querySelectorAll('.tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t === tab))
      document.querySelectorAll('.tab-panel').forEach((p) => {
        p.hidden = p.id !== 'tab-' + tab.getAttribute('data-tab')
      })
      if (tab.getAttribute('data-tab') === 'preview') renderPreview()
      if ((tab.getAttribute('data-tab') === 'stats' ||
           tab.getAttribute('data-tab') === 'platform-status') && !statsLoaded) loadStats()
      if (tab.getAttribute('data-tab') === 'security' && !securityLoaded) loadSecurity()
      if (tab.getAttribute('data-tab') === 'seo' && !seoLoaded) loadSeo()
      if (tab.getAttribute('data-tab') === 'alerts' && !alertsLoaded) loadAlerts()
      if (tab.getAttribute('data-tab') === 'maintenance' && !maintenanceLoaded) loadMaintenance()
      if (tab.getAttribute('data-tab') === 'winter' && !winterLoaded) loadWinter()
      if (tab.getAttribute('data-tab') === 'changelog' && !changelogLoaded) loadChangeLog()
      if (tab.getAttribute('data-tab') === 'diagnostics' && !diagnosticsLoaded) loadDiagnostics()
      if (tab.getAttribute('data-tab') === 'ads' && !adsLoaded) loadAds()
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
      editorDirty = false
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
    if (pass.length < 12) {
      error.textContent = 'كلمة السر لازم تكون 12 حرف على الأقل.'
      return
    }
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
    } catch (err) {
      error.textContent = err.message
      return
    }
    // Login succeeded; a dashboard-load failure is not a login
    // failure and must not be reported on the login form.
    try {
      await loadDashboard()
    } catch (err) {
      error.textContent =
        'تسجيل الدخول نجح، لكن تحميل الداشبورد فشل: ' + err.message +
        ' حدّث الصفحة.'
    }
  }
}

async function init() {
  // Each section initialises in isolation: a stale cached admin.html
  // missing one section's elements must not kill the whole dashboard
  // (same failure class as the replaceChildren null crash).
  for (const [name, fn] of [
    ['tabs', initTabs], ['actions', initActions], ['auth', initAuth],
    ['eye-toggles', initEyeToggles], ['app-announcement', initAppAnnouncement],
    ['stats', initStats], ['security', initSecurity],
    ['announcement-schedule', initAnnouncementSchedule], ['seo', initSeo],
    ['link-eyes', initLinkEyes], ['alerts', initAlerts],
    ['maintenance', initMaintenance], ['winter', initWinter],
    ['export-import', initExportImport],
    ['changelog', initChangeLog], ['diagnostics', initDiagnostics],
    ['ads', initAds], ['refresh', initRefresh],
  ]) {
    try { fn() } catch (e) { console.warn('admin section failed to init:', name, e) }
  }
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
