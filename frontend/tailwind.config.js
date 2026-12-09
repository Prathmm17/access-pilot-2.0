/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: '#0B0F17',
        panel: '#111827',
        surface: {
          DEFAULT: '#161E2E',
          base: '#0B0F17',
          panel: '#111827',
          raised: '#161E2E',
          elevated: '#1B2538',
        },
        border: {
          subtle: '#1E293B',
          default: '#2B394F',
          strong: '#3B4D6B',
        },
        text: {
          primary: '#F1F5F9',
          secondary: '#94A3B8',
          muted: '#64748B',
        },
        accent: {
          teal: '#14B8A6',
        },
        status: {
          amber: '#F59E0B',
          red: '#EF4444',
          blue: '#38BDF8',
        },
        borderSoft: '#1E293B',
        borderStrong: '#2B394F',
      },
    },
  },
  plugins: [],
};
