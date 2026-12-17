export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'] },
      colors: {
        ink: '#12232B',
        sea: { DEFAULT: '#0B6E6E', dark: '#085757', soft: '#D9EEEC' },
        mist: '#EEF3F4',
        line: '#D8E2E5',
        amber: '#F2A33A',
      },
    },
  },
  plugins: [],
}
