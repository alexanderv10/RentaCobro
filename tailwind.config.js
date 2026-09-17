/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        linen: '#E4D5B7',
        khaki: '#C9B79C',
        rosewood: '#A78A7F',
        taupe: '#6E5B5B',
        graphite: '#3F3A3A',
      },
      boxShadow: {
        soft: '0 20px 60px rgba(63, 58, 58, 0.12)',
        lift: '0 18px 45px rgba(63, 58, 58, 0.16)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
