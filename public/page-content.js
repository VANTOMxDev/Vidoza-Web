'use strict';
/* Applies admin-dashboard overrides to the static guide/legal pages.
 * Plain text only (textContent), and only where the saved text actually
 * differs from what is already rendered — so with no edits (or if the
 * fetch fails) the static fallback stays byte-for-byte the page as built. */
;(function () {
  var pageId = document.body && document.body.getAttribute('data-page')
  if (!pageId) return
  var norm = function (s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim() }
  fetch('/api/content', { headers: { Accept: 'application/json' } })
    .then(function (r) { return r.ok ? r.json() : null })
    .then(function (content) {
      var page = content && content.pages && content.pages[pageId]
      if (!page) return
      /* Legacy-default migration (SEO batch 2026-12-18): the stored
       * document still carries the pre-SEO built-in heroTitle/FAQ for
       * the guides (saved as a side effect of unrelated dashboard
       * edits). Values byte-equal to those legacy defaults are
       * unedited, so swap in the current defaults — the new static
       * H1/FAQ then stand, and the EN edited-note stays truthful.
       * Any real owner edit differs from the legacy value and is
       * applied exactly as before. */
      var LEGACY = {"instagram": {"heroTitle": "تنزيل إنستجرام بسهولة", "faq": [{"q": "أقدر أنزّل صوت الريل لوحده؟", "a": "أيوه، اختر «صوت فقط» وهينزل ملف صوت M4A من نفس الفيديو."}, {"q": "الكاروسيل بينزل كله ولا عنصر واحد؟", "a": "بتشوف كل العناصر بترتيبها، تحدد اللي عايزه، أو تنزّل الكل ZIP مرة واحدة."}, {"q": "محتاج حساب إنستجرام؟", "a": "لا، المحتوى العام بس ومن غير أي تسجيل دخول."}]}, "facebook": {"heroTitle": "تنزيل فيسبوك بسهولة", "faq": [{"q": "رابط المشاركة share/v بيشتغل؟", "a": "أيوه، بيتحل تلقائيًا لحد الريل أو الفيديو الأصلي قبل التحليل."}, {"q": "ليه الفيديو ممكن ينزل من غير صوت؟", "a": "لأن فيسبوك بيفصل الصوت في الجودات العالية؛ اختر «الاثنان معًا» أو استخدم التطبيق للدمج التلقائي."}, {"q": "أقدر أنزّل من مجموعة؟", "a": "المجموعات العامة بس؛ المغلقة محتاجة عضوية وحساب، وده بره نطاق Vidoza."}]}, "x": {"heroTitle": "تنزيل إكس بسهولة", "faq": [{"q": "روابط twitter.com القديمة شغالة؟", "a": "أيوه، بتتعرف وتتحلل زي روابط x.com بالظبط."}, {"q": "الصورة بتنزل بجودة أصلية؟", "a": "أيوه، بنطلب النسخة الأصلية من إكس مش المصغرة."}, {"q": "الفيديو الطويل بينزل كامل؟", "a": "لو المنشور عام والفيديو متاح، بينزل كامل بالجودة اللي تختارها، لحد حد حجم الموقع 500MB."}]}, "pinterest": {"heroTitle": "تنزيل بينترست بسهولة", "faq": [{"q": "الصورة بتنزل أصلية ولا مصغرة؟", "a": "أصلية، بأعلى دقة متاحة للبن العام."}, {"q": "روابط pin.it شغالة؟", "a": "أيوه، بتتحل تلقائيًا لحد البن."}, {"q": "أقدر أنزّل بورد كامل؟", "a": "حاليًا بن واحد في كل مرة، عشان كل تنزيل يكون مقصود وواضح."}]}, "threads": {"heroTitle": "تنزيل ثريدز بسهولة", "faq": [{"q": "رابط share من التطبيق بيشتغل؟", "a": "أيوه، بيتحل للمنشور الأصلي تلقائيًا."}, {"q": "الصور المتعددة بتنزل بترتيبها؟", "a": "أيوه، بنفس ترتيب ظهورها في المنشور."}, {"q": "محتاج حساب ثريدز أو إنستجرام؟", "a": "لا، المحتوى العام بس."}]}, "tiktok": {"heroTitle": "تنزيل تيك توك بسهولة", "faq": [{"q": "الفيديو بينزل بصوته؟", "a": "أيوه، الصوت مدمج في نسخة تيك توك الأصلية."}, {"q": "السلايدشو الصور بتنزل كلها؟", "a": "أيوه، كل الصور بترتيبها، وتقدر تنزّل الصوت المرافق لوحده."}, {"q": "الروابط القصيرة vt شغالة؟", "a": "أيوه، بتتحل للفيديو الأصلي تلقائيًا."}]}, "youtube": {"heroTitle": "تنزيل يوتيوب بسهولة", "faq": [{"q": "الـShorts بتنزل؟", "a": "أيوه، زي أي فيديو وبجوداتها المتاحة."}, {"q": "أقدر أنزّل الصوت بس MP3؟", "a": "الصوت بينزل M4A بجودته الأصلية من غير إعادة ترميز، وبيشتغل على كل الأجهزة."}, {"q": "ليه 1080p بتنزل ملفين؟", "a": "لأن يوتيوب بيفصل الصوت في الجودات العالية؛ التطبيق بيدمجهم في ملف واحد."}]}, "snapchat": {"heroTitle": "تنزيل سناب شات بسهولة", "faq": [{"q": "أقدر أنزّل ستوري صديقي؟", "a": "لا، الستوريز الخاصة مش متاحة، والمحتوى العام بس هو المدعوم."}, {"q": "Spotlight بينزل بصوته؟", "a": "أيوه لو الرابط العام عارض ملف الوسائط، بينزل بصوته."}, {"q": "محتاج حساب سناب شات؟", "a": "لا، الروابط العامة بس."}]}}
      var legacy = LEGACY[pageId]
      var current = (window.__vidozaPageDefaults || {})[pageId]
      if (legacy && current) {
        if (page.heroTitle === legacy.heroTitle) page.heroTitle = current.heroTitle
        var sameFaq = Array.isArray(page.faq) &&
          JSON.stringify(page.faq) === JSON.stringify(legacy.faq)
        if (sameFaq) page.faq = current.faq
      }
      if (window.__vidozaLang === 'en') {
        /* English shows the translated built-in defaults. If the owner
           edited this page in Arabic, say so instead of machine-translating. */
        var stable = function (v) {
          if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']'
          if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(function (k) {
            return JSON.stringify(k) + ':' + stable(v[k])
          }).join(',') + '}'
          return JSON.stringify(v == null ? null : v)
        }
        var def = (window.__vidozaPageDefaults || {})[pageId]
        if (def && stable(page) !== stable(def) && window.__vidozaEditedNote) window.__vidozaEditedNote()
        return
      }
      document.querySelectorAll('[data-edit]').forEach(function (node) {
        var value = page[node.getAttribute('data-edit')]
        if (typeof value === 'string' && value && norm(value) !== norm(node.textContent)) {
          node.textContent = value
        }
      })
      if (Array.isArray(page.cards)) {
        document.querySelectorAll('[data-edit-card]').forEach(function (card) {
          var data = page.cards[Number(card.getAttribute('data-edit-card'))]
          if (!data) return
          var title = card.querySelector('[data-edit-card-title]')
          if (title && data.title && norm(data.title) !== norm(title.textContent)) {
            title.textContent = data.title
          }
          if (typeof data.body === 'string' && data.body) {
            var current = Array.prototype.map
              .call(card.querySelectorAll('p, li'), function (n) { return norm(n.textContent) })
              .filter(Boolean)
              .join('\n')
            var next = data.body.split('\n').map(norm).filter(Boolean).join('\n')
            if (next && next !== current) {
              Array.prototype.forEach.call(card.querySelectorAll('p, ul, ol'), function (n) { n.remove() })
              var p = document.createElement('p')
              p.style.whiteSpace = 'pre-line'
              p.textContent = data.body
              card.appendChild(p)
            }
          }
        })
      }
      var faqSection = document.querySelector('[data-edit-faq]')
      if (faqSection && Array.isArray(page.faq) && page.faq.length) {
        var currentFaq = Array.prototype.map.call(faqSection.querySelectorAll('details'), function (d) {
          var q = d.querySelector('summary')
          var a = d.querySelector('p')
          return { q: norm(q && q.textContent), a: norm(a && a.textContent) }
        })
        var nextFaq = page.faq
          .filter(function (f) { return f && f.q && f.a })
          .map(function (f) { return { q: norm(f.q), a: norm(f.a) } })
        if (JSON.stringify(nextFaq) !== JSON.stringify(currentFaq)) {
          Array.prototype.forEach.call(faqSection.querySelectorAll('details'), function (d) { d.remove() })
          nextFaq.forEach(function (f) {
            var details = document.createElement('details')
            var summary = document.createElement('summary')
            summary.textContent = f.q
            var p = document.createElement('p')
            p.textContent = f.a
            details.appendChild(summary)
            details.appendChild(p)
            faqSection.appendChild(details)
          })
        }
      }
    })
    .catch(function () { /* static fallback stays */ })
})()

/* Ads privacy card: shown only for an external ad network slot; the
   built-in test creative has no network, cookies or tracking. */
;(function () {
  var card = document.getElementById('ads-privacy')
  if (!card) return
  fetch('/api/ads').then(function (r) { return r.json() }).then(function (d) {
    if (d && d.slots && Object.values(d.slots).some(function (s) { return s && s.source !== 'test' })) card.hidden = false
  }).catch(function () {})
})()
