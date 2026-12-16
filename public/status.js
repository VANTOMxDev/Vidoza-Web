'use strict'
/* Public platform status: aggregate state only from /api/platform-status.
 * Everything rendered with textContent (plain text, no HTML injection). */
(function () {
  var EN = window.__vidozaLang === 'en'
  var NAMES = EN
    ? { instagram: 'Instagram', facebook: 'Facebook', x: 'X', pinterest: 'Pinterest',
        threads: 'Threads', tiktok: 'TikTok', youtube: 'YouTube', snapchat: 'Snapchat' }
    : { instagram: 'إنستجرام', facebook: 'فيسبوك', x: 'إكس', pinterest: 'بينترست',
        threads: 'ثريدز', tiktok: 'تيك توك', youtube: 'يوتيوب', snapchat: 'سناب شات' }
  var LABELS = EN
    ? { ok: 'Working', warning: 'Temporary issues', down: 'Temporarily down', unknown: 'No data yet',
        operational: 'Working', degraded: 'Degraded', unavailable: 'Unavailable',
        authentication_required: 'Login required / blocked',
        unsupported_content: 'Unsupported content' }
    : { ok: 'شغالة', warning: 'مشاكل مؤقتة', down: 'متوقفة مؤقتًا', unknown: 'لسه مفيش بيانات',
        operational: 'شغالة', degraded: 'أداء متدهور', unavailable: 'غير متاحة حاليًا',
        authentication_required: 'محتاجة تسجيل دخول / حجب',
        unsupported_content: 'محتوى غير مدعوم' }
  var T = EN ? {
    unknown: 'No analyses or downloads recorded for this platform yet. Try a link and its status will appear here.',
    ok: 'Last successful analysis or download',
    cairo: ' (Cairo time).', cairo2: ' (Cairo time)',
    failed: 'Last attempt failed', reason: ' — reason: ',
    reasonGeneric: 'the platform refused the request',
    times: function (n) { return ' Failed ' + n + ' times in a row.' },
    retry: ' Try again in a bit, or use the app.',
    lastOk: 'Last success: ',
    web: 'Website status', app: 'App status',
    loading: 'Loading platform status…',
    note: 'This status comes from aggregate numbers only: last success and failure per platform, with no data about visitors or their links. Some platforms occasionally block the site server; then the app is the stronger route.',
    error: 'Could not load platform status right now. Refresh the page, or try your link directly from the homepage.',
  } : {
    unknown: 'لسه مفيش تحليلات أو تنزيلات مسجلة للمنصة دي. جرّب رابط وهتظهر حالتها هنا.',
    ok: 'آخر تحليل أو تنزيل ناجح',
    cairo: ' (بتوقيت القاهرة).', cairo2: ' (بتوقيت القاهرة)',
    failed: 'آخر محاولة فشلت', reason: ' — السبب: ',
    reasonGeneric: '',
    times: function (n) { return ' فشلت ' + n + ' مرات ورا بعض.' },
    retry: ' جرّب تاني بعد شوية، أو استخدم التطبيق.',
    lastOk: 'آخر نجاح: ',
    web: 'حالة الموقع', app: 'حالة التطبيق',
    loading: 'جاري تحميل حالة المنصات…',
    note: 'الحالة دي من أرقام مجمعة بس: آخر نجاح وفشل لكل منصة، من غير أي بيانات عن الزوار أو روابطهم. بعض المنصات ممكن تحجب خادم الموقع أحيانًا، وساعتها التطبيق هو البديل الأقوى.',
    error: 'تعذر تحميل حالة المنصات دلوقتي. جرّب تحدّث الصفحة، أو جرّب رابطك مباشرة من الصفحة الرئيسية.',
  }
  var root = document.getElementById('status-root')
  if (!root) return

  function el(tag, cls, text) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }
  function when(ts) {
    if (!ts) return null
    try {
      return new Date(ts).toLocaleString(EN ? 'en-GB' : 'ar-EG', {
        timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short',
      })
    } catch (e) { return null }
  }
  function section(title, rows) {
    var wrap = document.createElement('section')
    var h = el('h2', null, title)
    h.style.cssText = 'text-align:center;font-size:1.5rem;font-weight:900;margin:0 0 1rem'
    wrap.appendChild(h)
    var grid = el('div', 'status-grid')
    rows.forEach(function (r) {
      var card = el('article', 'status-card')
      var head = el('h2')
      var dot = el('span', 'status-dot ' + r.state)
      dot.setAttribute('aria-hidden', 'true')
      var health = r.healthState || r.state
      head.append(dot, document.createTextNode(NAMES[r.id] || r.id),
        el('span', 'status-badge ' + r.state,
          (!EN && r.healthLabelAr) || LABELS[health] || health))
      card.appendChild(head)
      if (r.state === 'unknown') {
        card.appendChild(el('p', null, T.unknown))
      } else if (r.state === 'ok') {
        var okWhen = when(r.lastSuccessAt)
        card.appendChild(el('p', null, T.ok + (okWhen ? ': ' + okWhen + T.cairo : '.')))
      } else {
        var failWhen = when(r.lastFailureAt)
        var msg = T.failed + (failWhen ? ' ' + failWhen + T.cairo2 : '')
        if (r.lastFailureReasonAr) msg += T.reason + (EN ? T.reasonGeneric : r.lastFailureReasonAr) + '.'
        if (r.consecutiveFailures > 1) msg += T.times(r.consecutiveFailures)
        msg += T.retry
        card.appendChild(el('p', null, msg))
        var lastOk = when(r.lastSuccessAt)
        if (lastOk) card.appendChild(el('p', null, T.lastOk + lastOk + T.cairo))
      }
      if (r.successRate != null && r.state !== 'unknown') {
        card.appendChild(el('p', null,
          (EN ? 'Success rate: ' : 'معدل النجاح: ') + r.successRate + (EN ? '%' : '٪')))
      }
      grid.appendChild(card)
    })
    wrap.appendChild(grid)
    return wrap
  }

  root.appendChild(el('p', 'status-note', T.loading))
  fetch('/api/platform-status', { headers: { Accept: 'application/json' } })
    .then(function (res) { if (!res.ok) throw new Error(String(res.status)); return res.json() })
    .then(function (data) {
      root.replaceChildren()
      if (Array.isArray(data.web) && data.web.length) root.appendChild(section(T.web, data.web))
      if (Array.isArray(data.app) && data.app.length) root.appendChild(section(T.app, data.app))
root.appendChild(el('p', 'status-note', T.note))
    })
    .catch(function () {
root.replaceChildren(el('p', 'status-note', T.error))
    })
})()
