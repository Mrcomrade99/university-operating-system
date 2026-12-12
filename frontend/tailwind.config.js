/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Inter Variable"', 'Inter', 'system-ui', 'Segoe UI', 'sans-serif'] },
      colors: {
        brand: {
          50: '#eef4fb', 100: '#d9e6f5', 200: '#b5cdea', 300: '#86acda', 400: '#5786c6',
          500: '#3767ad', 600: '#2a5192', 700: '#234277', 800: '#1f3862', 900: '#1b2f50', 950: '#111d33'
        }
      },
      boxShadow: { card: '0 1px 2px rgba(16,24,40,.05), 0 1px 3px rgba(16,24,40,.06)' }
    }
  },
  plugins: []
};
