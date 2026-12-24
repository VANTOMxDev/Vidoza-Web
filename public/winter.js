// Vidoza winter snow — JavaScript canvas engine (2026-12-21, owner
// order: realistic, JS-driven, every page; calmed 2026-12-22 at owner
// order: fewer, slower, smaller, softer flakes — easy on the eyes). One dashboard switch
// («التأثيرات الشتوية») controls it: the Worker injects the state as
// #vidoza-winter JSON on the homepage and stamps data-winter on static
// pages; this script does nothing when winter is off, and respects
// prefers-reduced-motion. Decoration only: pointer-events none.
(function () {
  'use strict'
  if (window.__vidozaWinterSnow) return
  function winterEnabled() {
    var root = document.documentElement
    if (root && root.getAttribute('data-winter') === 'off') return false
    if (root && root.getAttribute('data-winter') === 'on') return true
    var el = document.getElementById('vidoza-winter')
    if (el && el.textContent) {
      try { return JSON.parse(el.textContent).enabled !== false } catch (e) { return true }
    }
    return true
  }
  if (!winterEnabled()) return
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  var canvas = document.createElement('canvas')
  canvas.className = 'winter-snow'
  // Inline fixed positioning: never depend on a (possibly cached) stylesheet,
  // otherwise the canvas sits in flow after the footer = huge blank page.
  canvas.style.position = 'fixed'; canvas.style.inset = '0'
  canvas.style.zIndex = '65'; canvas.style.pointerEvents = 'none'
  canvas.style.display = 'block'; canvas.style.margin = '0'
  canvas.setAttribute('aria-hidden', 'true')
  var ctx = canvas.getContext('2d')
  if (!ctx) return
  document.body.appendChild(canvas)

  var W = 0, H = 0, flakes = [], bursts = [], raf = 0, last = 0, running = true
  var pointerX = 0.5, pointerWind = 0
  var rand = function (a, b) { return a + Math.random() * (b - a) }

  function makeFlake(anywhere) {
    var depth = Math.pow(Math.random(), 1.6) // many far, few near
    var z = 0.25 + depth * 0.75
    return {
      x: Math.random() * W,
      y: anywhere ? Math.random() * H : -12,
      z: z,
      r: 0.55 + z * 2.0,
      speed: 14 + z * 38,
      swayAmp: 5 + z * 16,
      swayFreq: rand(0.25, 0.6),
      phase: rand(0, Math.PI * 2),
      rot: rand(0, Math.PI * 2),
      rotSpeed: rand(-0.45, 0.45),
      crystal: z > 0.8 && Math.random() < 0.35,
      alpha: 0.22 + z * 0.42
    }
  }
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5)
    W = window.innerWidth; H = window.innerHeight
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr)
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px'
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    var count = Math.max(34, Math.min(95, Math.round(W * H / 26000)))
    flakes = []
    for (var i = 0; i < count; i++) flakes.push(makeFlake(true))
    flakes.sort(function (a, b) { return a.z - b.z })
  }
  function drawCrystal(f, x, y) {
    var r = f.r * 2.1
    ctx.save()
    ctx.translate(x, y); ctx.rotate(f.rot)
    ctx.strokeStyle = 'rgba(255,255,255,' + f.alpha + ')'
    ctx.lineWidth = Math.max(0.7, f.r * 0.32)
    ctx.lineCap = 'round'
    ctx.beginPath()
    for (var i = 0; i < 6; i++) {
      var a = i * Math.PI / 3
      var ex = Math.cos(a) * r, ey = Math.sin(a) * r
      ctx.moveTo(0, 0); ctx.lineTo(ex, ey)
      var bx = Math.cos(a) * r * 0.55, by = Math.sin(a) * r * 0.55
      ctx.moveTo(bx, by)
      ctx.lineTo(bx + Math.cos(a - 0.7) * r * 0.34, by + Math.sin(a - 0.7) * r * 0.34)
      ctx.moveTo(bx, by)
      ctx.lineTo(bx + Math.cos(a + 0.7) * r * 0.34, by + Math.sin(a + 0.7) * r * 0.34)
    }
    ctx.stroke()
    ctx.restore()
  }
  function frame(now) {
    if (!running) return
    var dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
    last = now
    var t = now / 1000
    // Layered wind: slow drift + occasional gusts + gentle pointer push.
    var wind = Math.sin(t * 0.22) * 7 + Math.sin(t * 0.061 + 1.7) * 11 +
      Math.pow(Math.max(0, Math.sin(t * 0.13 + 0.6)), 3) * 16 + pointerWind
    pointerWind *= 0.96
    ctx.clearRect(0, 0, W, H)
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i]
      f.y += f.speed * dt
      f.phase += f.swayFreq * dt * Math.PI
      f.rot += f.rotSpeed * dt
      f.x += (wind * (0.25 + f.z * 0.75) + Math.cos(f.phase) * f.swayAmp * 0.55) * dt
      if (f.y > H + 14) { flakes[i] = makeFlake(false); continue }
      if (f.x > W + 16) f.x = -14
      if (f.x < -16) f.x = W + 14
      var x = f.x + Math.sin(f.phase) * f.swayAmp * 0.35
      if (f.crystal) { drawCrystal(f, x, f.y); continue }
      var g = ctx.createRadialGradient(x, f.y, 0, x, f.y, f.r * 2.2)
      g.addColorStop(0, 'rgba(255,255,255,' + f.alpha + ')')
      g.addColorStop(0.45, 'rgba(240,247,255,' + (f.alpha * 0.55) + ')')
      g.addColorStop(1, 'rgba(240,247,255,0)')
      ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(x, f.y, f.r * 2.2, 0, Math.PI * 2); ctx.fill()
    }
    // Button-press snow puff (animorio snow-on-the-cards style):
    // flakes shake off the pressed button, arc up, then settle down.
    for (var j = bursts.length - 1; j >= 0; j--) {
      var b = bursts[j]
      b.life -= dt
      if (b.life <= 0) { bursts.splice(j, 1); continue }
      b.vy += 260 * dt
      b.x += b.vx * dt; b.y += b.vy * dt
      b.rot += b.rotSpeed * dt
      var ba = Math.min(1, b.life / 0.45) * b.alpha
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot)
      ctx.fillStyle = 'rgba(255,255,255,' + ba + ')'
      ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }
    raf = requestAnimationFrame(frame)
  }
  function snowBurst(rect, scale) {
    var n = Math.round(Math.max(14, Math.min(34, Math.round(rect.width / 7))) * (scale || 1))
    for (var i = 0; i < n; i++) {
      bursts.push({
        x: rect.left + Math.random() * rect.width,
        y: rect.top + rand(-3, 5),
        vx: rand(-46, 46), vy: rand(-118, -34),
        r: rand(1.1, 3.4), alpha: rand(0.65, 1),
        rot: rand(0, Math.PI * 2), rotSpeed: rand(-3, 3),
        life: rand(0.65, 1.15)
      })
    }
    if (bursts.length > 260) bursts.splice(0, bursts.length - 260)
  }
  document.addEventListener('pointerdown', function (e) {
    var el = e.target && e.target.closest
      ? e.target.closest('[data-winter-burst], button, a.btn-brand, [role="button"], input[type="submit"]')
      : null
    if (!el) return
    var tagged = el.hasAttribute && el.hasAttribute('data-winter-burst')
    if (el.disabled && !tagged) return
    // Owner-named buttons («تحليل الرابط» + «نسخ الرابط») get a bigger puff.
    snowBurst(el.getBoundingClientRect(), tagged ? 1.7 : 1)
  }, { passive: true })
  var resizeTimer = 0
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 160)
  })
  window.addEventListener('pointermove', function (e) {
    var nx = e.clientX / Math.max(1, W)
    pointerWind = Math.max(-14, Math.min(14, pointerWind + (nx - pointerX) * 70))
    pointerX = nx
  }, { passive: true })
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { running = false; cancelAnimationFrame(raf); last = 0 }
    else if (!running) { running = true; raf = requestAnimationFrame(frame) }
  })
  resize()
  raf = requestAnimationFrame(frame)
  window.__vidozaWinterSnow = { canvas: canvas, flakes: function () { return flakes.length } }
})()
