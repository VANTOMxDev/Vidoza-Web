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

/* Ads privacy card: shown only when an ad slot is actually enabled. */
;(function () {
  var card = document.getElementById('ads-privacy')
  if (!card) return
  fetch('/api/ads').then(function (r) { return r.json() }).then(function (d) {
    if (d && d.slots && Object.keys(d.slots).length) card.hidden = false
  }).catch(function () {})
})()
