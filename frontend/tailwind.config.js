/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: '#111113',
        panel: '#1D1D21',
        surface: {
          DEFAULT: '#1D1D21',
          base: '#111113',
          panel: '#1D1D21',
          raised: '#252529',
          elevated: '#252529',
        },
        border: {
          subtle: '#26262B',
          default: '#303034',
          strong: '#424248',
        },
        text: {
          primary: '#F5F5F5',
          secondary: '#929299',
          muted: '#6E6E77',
        },
        accent: {
          DEFAULT: '#FF625D',
          coral: '#FF625D',
          teal: '#2DD4BF',
        },
        status: {
          emerald: '#34D399',
          amber: '#F59E0B',
          red: '#FF625D',
          blue: '#60A5FA',
        },
        borderSoft: '#26262B',
        borderStrong: '#303034',
      },
      boxShadow: {
        raycast: '0 16px 48px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(48, 48, 52, 0.9)',
        window: '0 8px 28px rgba(0, 0, 0, 0.36)',
      },
    },
  },
  plugins: [],
};
