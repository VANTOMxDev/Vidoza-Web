'use strict'
/* «ما الجديد»: entries come from the dashboard content document
 * (/api/content -> whatsNew), rendered as plain text only. If the
 * document has no whatsNew yet (saved before this feature), the seeded
 * defaults below show instead — same texts as the built-in defaults. */
(function () {
  var SEED = {
    title: 'ما الجديد في Vidoza',
    intro: 'أحدث تحديثات التطبيق والموقع، من الأحدث للأقدم.',
    entries: [
      { version: 'تطبيق vc43', date: '2026-12-16', body: 'إعلانات لوحة التحكم بقت تظهر مع كل فتح للتطبيق على طول، من غير انتظار. نفس الإعلان مش هيتكرر بعد ما تدوس «لاحقًا».' },
      { version: 'تطبيق vc42', date: '2026-12-16', body: 'إصلاح توافق التثبيت: ملف التطبيق بقى موقّع بثلاث صيغ توافق، فبيتثبت فوق الإصدارات السابقة وبيشتغل مع مثبت النظام وتطبيقات التثبيت الخارجية.' },
      { version: 'تطبيق vc41', date: '2026-12-16', body: 'إحصائيات مجمعة للوحة التحكم مصنفة بين الموقع والتطبيق، مع مفتاح إيقاف في الإعدادات. أرقام مجمعة بس، من غير أي بيانات شخصية.' },
      { version: 'تطبيق vc40', date: '2026-12-16', body: 'أسماء المنصات الثمانية بقت كاملة ومتوازنة في صفين، من غير ما تتقص على الشاشات الصغيرة.' },
      { version: 'الموقع', date: '2026-12-16', body: 'لوحة تحكم خاصة لتعديل نصوص الموقع والإعلانات والروابط، إحصائيات وحالة منصات مصنفة بين الموقع والتطبيق، وضع صيانة، تصدير واستيراد المحتوى، تثبيت الموقع كتطبيق، وواجهة إنجليزية للصفحة الرئيسية والأداة.' },
    ],
  }
  var EN = window.__vidozaLang === 'en'
  var SEED_EN = {
    title: "What's new in Vidoza",
    intro: 'The latest app and website updates, newest first.',
    entries: [
      { version: 'App vc43', date: '2026-12-16', body: 'Dashboard announcements now appear on every app open right away, with no waiting. The same announcement never repeats after you tap Later.' },
      { version: 'App vc42', date: '2026-12-16', body: 'Installer compatibility fix: the app file is now signed with three compatibility schemes, installs over previous versions, and works with the system installer and third-party installers.' },
      { version: 'App vc41', date: '2026-12-16', body: 'Aggregate dashboard statistics split between website and app, with an off switch in Settings. Aggregate numbers only, no personal data.' },
      { version: 'App vc40', date: '2026-12-16', body: 'All eight platform names are now complete and balanced in two rows, never cut off on small screens.' },
      { version: 'Website', date: '2026-12-16', body: 'Private dashboard for editing site texts, announcements and links; statistics and platform status split between website and app; maintenance mode; content export/import; installable site app; and an English homepage and tool.' },
    ],
  }
  var root = document.getElementById('whatsnew-root')
  if (!root) return
  function el(tag, cls, text) {
    var n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }
  function render(w) {
    root.replaceChildren()
    var list = el('div', 'wn-list')
    ;(w.entries || []).forEach(function (e) {
      var card = el('article', 'wn-card')
      var head = el('div', 'wn-head')
      head.append(el('span', 'wn-ver', e.version || ''), el('span', 'wn-date', e.date || ''))
      card.append(head, el('p', null, e.body || ''))
      list.appendChild(card)
    })
    if (!list.children.length) list.appendChild(el('p', 'status-note', EN ? 'No updates published yet.' : 'مفيش تحديثات منشورة لسه.'))
    root.appendChild(list)
    var cta = el('p', 'status-note')
    var a = el('a', null, EN ? 'Download the latest app release' : 'حمّل أحدث إصدار من التطبيق')
    a.href = '/api/latest-app'
    a.style.cssText = 'color:#FF5A60;font-weight:800'
    cta.appendChild(a)
    root.appendChild(cta)
  }
  render(EN ? SEED_EN : SEED)
  fetch('/api/content', { headers: { Accept: 'application/json' } })
    .then(function (res) { return res.ok ? res.json() : null })
    .then(function (doc) {
      var w = doc && doc.whatsNew
      if (w && Array.isArray(w.entries) && w.entries.length) {
        if (EN) {
          /* Dashboard entries are Arabic; never machine-translate his edits.
             Show the English built-in seed, with a note if his entries differ. */
          var same = JSON.stringify(w.entries) === JSON.stringify(SEED.entries)
          if (!same && window.__vidozaEditedNote) window.__vidozaEditedNote()
        } else render(w)
      }
    })
    .catch(function () { /* seed stays */ })
})()
