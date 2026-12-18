import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Inline the (small, ~8 KB gz) homepage CSS into index.html so the static
// above-the-fold shell paints without a render-blocking stylesheet
// request, and mark the module bundle fetchpriority=high. Other pages
// are static files in public/ and keep their own stylesheets.
function inlineCss(): Plugin {
  return {
    name: 'vidoza-inline-css',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const html = bundle['index.html']
      if (!html || html.type !== 'asset') return
      let source = String(html.source)
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === 'asset' && name.endsWith('.css')) {
          const css = String(item.source)
          source = source.replace(
            new RegExp(`<link rel="stylesheet"[^>]*href="/${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>`),
            () => `<style>${css}</style>`,
          )
          delete bundle[name]
        }
      }
      source = source.replace(
        /<script type="module" crossorigin src="(\/assets\/[^"]+\.js)">/,
        '<script type="module" crossorigin fetchpriority="high" src="$1">',
      )
      html.source = source
    },
  }
}

export default defineConfig({
  plugins: [react(), inlineCss()],
})
