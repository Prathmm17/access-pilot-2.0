/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Geist Sans"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: '#F4F1FA',
        panel: '#FFFFFF',
        surface: {
          DEFAULT: '#FFFFFF',
          base: '#F4F1FA',
          panel: '#FFFFFF',
          raised: '#FBF9FE',
          elevated: '#F3EEFC',
        },
        border: {
          subtle: '#EDE8F6',
          default: '#E3DCEF',
          strong: '#D0C6E6',
        },
        text: {
          primary: '#181826',
          secondary: '#5E5B72',
          muted: '#7E7B94',
        },
        accent: {
          DEFAULT: '#7C3AED',
          violet: '#7C3AED',
          orchid: '#A855F7',
          pink: '#EC4899',
          coral: '#7C3AED',
          teal: '#059669',
        },
        status: {
          emerald: '#16A34A',
          amber: '#D97706',
          red: '#E11D48',
          blue: '#2563EB',
        },
      },
      boxShadow: {
        glass: '0 4px 24px rgba(32, 24, 68, 0.05), 0 1px 2px rgba(32, 24, 68, 0.04)',
        command: '0 10px 32px rgba(88, 56, 160, 0.10), 0 2px 6px rgba(32, 24, 68, 0.05)',
        raycast: '0 22px 60px rgba(28, 22, 56, 0.18), 0 0 0 1px rgba(212, 202, 236, 0.9)',
        window: '0 6px 24px rgba(30, 24, 62, 0.05)',
      },
    },
  },
  plugins: [],
};
