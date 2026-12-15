/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Poppins', 'sans-serif'] },
      // KMS Theme (same as project-kms)
      colors: {
        brand: { DEFAULT: '#0C4C7D', hover: '#0A3F68', deep: '#093A60', light: '#E8F1F8', accent: '#F5B83D' },
        page: { DEFAULT: '#F5F7FA', 2: '#EEF1F6' },
        // Same values as C in components/Common (text / text2 / text3, border / border2), as class names:
        // text-ink, text-ink-2, text-ink-3, border-line, border-line-strong, bg-page, bg-page-2.
        ink: { DEFAULT: '#0F172A', 2: '#475569', 3: '#94A3B8' },
        line: { DEFAULT: '#E2E8F0', strong: '#CBD5E1' },
      },
      // Hover / colour changes everywhere: a soft ease-out (quick start, gentle settle)
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      transitionDuration: { DEFAULT: '250ms' },
      // Short motion (≤ 250ms) for pages, dialogs, menus; turned off for prefers-reduced-motion in index.css
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'page-in': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'none' } },
        'pop-in': { from: { opacity: '0', transform: 'scale(0.96) translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'sheet-up': { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        'drop-in': { from: { opacity: '0', transform: 'translateY(-6px) scale(0.98)' }, to: { opacity: '1', transform: 'none' } },
        'item-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'drawer-in': { from: { transform: 'translateX(-100%)' }, to: { transform: 'none' } },
      },
      animation: {
        'fade-in': 'fade-in 150ms ease-out',
        'page-in': 'page-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'pop-in': 'pop-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'sheet-up': 'sheet-up 240ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        'drop-in': 'drop-in 150ms ease-out',
        'item-in': 'item-in 200ms ease-out both',
        'drawer-in': 'drawer-in 260ms cubic-bezier(0.2, 0.8, 0.2, 1)',
      },
    },
  },
  plugins: [],
};
