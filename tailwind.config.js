/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#191B1F',
        ink2: '#1E1F23',
        card: '#202126',
        field: '#151619',
        brand: '#C51D24',
        branddark: '#951519',
        brandlight: '#E52A30',
        muted: '#A5A5AA',
        faint: '#92959D', // WCAG AA >=5.3:1 on ink/card/field (was #777980, 3.7:1)
        brandtext: '#FF5A60', // red for small text, AA >=5.2:1; brandlight stays for large/bold
        line: '#373940',
      },
      fontFamily: {
        tajawal: ['Tajawal', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        raise: '8px 8px 20px rgba(0,0,0,.45), -6px -6px 16px rgba(255,255,255,.03)',
        sink: 'inset 6px 6px 14px rgba(0,0,0,.55), inset -4px -4px 10px rgba(255,255,255,.025)',
        glow: '0 10px 34px rgba(197,29,36,.38)',
      },
    },
  },
  plugins: [],
}
