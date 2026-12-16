'use strict'
/* Public platform status: aggregate state only from /api/platform-status.
 * Everything rendered with textContent (plain text, no HTML injection). */
(function () {
  var NAMES = {
    instagram: 'إنستجرام', facebook: 'فيسبوك', x: 'إكس', pinterest: 'بينترست',
    threads: 'ثريدز', tiktok: 'تيك توك', youtube: 'يوتيوب', snapchat: 'سناب شات',
  }
  var LABELS = { ok: 'شغالة', warning: 'مشاكل مؤقتة', down: 'متوقفة مؤقتًا', unknown: 'لسه مفيش بيانات' }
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
      return new Date(ts).toLocaleString('ar-EG', {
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
      head.append(dot, document.createTextNode(NAMES[r.id] || r.id),
        el('span', 'status-badge ' + r.state, LABELS[r.state] || r.state))
      card.appendChild(head)
      if (r.state === 'unknown') {
        card.appendChild(el('p', null, 'لسه مفيش تحليلات أو تنزيلات مسجلة للمنصة دي. جرّب رابط وهتظهر حالتها هنا.'))
      } else if (r.state === 'ok') {
        var okWhen = when(r.lastSuccessAt)
        card.appendChild(el('p', null, 'آخر تحليل أو تنزيل ناجح' + (okWhen ? ': ' + okWhen + ' (بتوقيت القاهرة).' : '.')))
      } else {
        var failWhen = when(r.lastFailureAt)
        var msg = 'آخر محاولة فشلت' + (failWhen ? ' ' + failWhen + ' (بتوقيت القاهرة)' : '')
        if (r.lastFailureReasonAr) msg += ' — السبب: ' + r.lastFailureReasonAr + '.'
        if (r.consecutiveFailures > 1) msg += ' فشلت ' + r.consecutiveFailures + ' مرات ورا بعض.'
        msg += ' جرّب تاني بعد شوية، أو استخدم التطبيق.'
        card.appendChild(el('p', null, msg))
        var lastOk = when(r.lastSuccessAt)
        if (lastOk) card.appendChild(el('p', null, 'آخر نجاح: ' + lastOk + ' (بتوقيت القاهرة).'))
      }
      grid.appendChild(card)
    })
    wrap.appendChild(grid)
    return wrap
  }

  root.appendChild(el('p', 'status-note', 'جاري تحميل حالة المنصات…'))
  fetch('/api/platform-status', { headers: { Accept: 'application/json' } })
    .then(function (res) { if (!res.ok) throw new Error(String(res.status)); return res.json() })
    .then(function (data) {
      root.replaceChildren()
      if (Array.isArray(data.web) && data.web.length) root.appendChild(section('حالة الموقع', data.web))
      if (Array.isArray(data.app) && data.app.length) root.appendChild(section('حالة التطبيق', data.app))
      root.appendChild(el('p', 'status-note',
        'الحالة دي من أرقام مجمعة بس: آخر نجاح وفشل لكل منصة، من غير أي بيانات عن الزوار أو روابطهم. ' +
        'بعض المنصات ممكن تحجب خادم الموقع أحيانًا، وساعتها التطبيق هو البديل الأقوى.'))
    })
    .catch(function () {
      root.replaceChildren(el('p', 'status-note',
        'تعذر تحميل حالة المنصات دلوقتي. جرّب تحدّث الصفحة، أو جرّب رابطك مباشرة من الصفحة الرئيسية.'))
    })
})()
