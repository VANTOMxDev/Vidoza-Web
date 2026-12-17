'use strict';
/* Install prompt helper: shows the pending link (if any) and, on Android,
 * a retry button that opens it in the Vidoza app via an intent URL whose
 * browser fallback is this same page. */
(function () {
  var params = new URLSearchParams(window.location.search)
  var raw = params.get('url') || ''
  var url = null
  try {
    var parsed = new URL(raw)
    if (parsed.protocol === 'https:') url = parsed.toString()
  } catch (e) { /* no pending link */ }
  if (!url) return

  var pending = document.getElementById('pending-link')
  var pendingUrl = document.getElementById('pending-url')
  if (pending && pendingUrl) {
    pendingUrl.textContent = url
    pending.hidden = false
  }

  if (!/Android/i.test(navigator.userAgent)) return
  var retryRow = document.getElementById('retry-row')
  var retry = document.getElementById('retry-open')
  if (!retryRow || !retry) return
  var fallback = window.location.origin + '/install?url=' + encodeURIComponent(url)
  retry.href =
    'intent://' + url.replace(/^https?:\/\//, '') +
    '#Intent;scheme=https;package=com.vidoza.app;S.browser_fallback_url=' +
    encodeURIComponent(fallback) + ';end'
  retryRow.hidden = false
})()
