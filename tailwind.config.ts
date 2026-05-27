import type { Config } from 'tailwindcss'
import typography from '@tailwindcss/typography'

export default {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        gemini: {
          'gradient-start': '#6366f1',
          'gradient-end': '#a855f7',
        },
        // === claude.ai 风格 (W7 UI 重写, 跟 src/renderer/lib/claude-tokens.ts 对齐) ===
        claude: {
          bg: '#fafaf8',
          bgSoft: '#f6f5f1',
          card: '#ffffff',
          border: '#e8e6e1',
          borderSoft: '#f0eee7',
          text: '#2c2c2c',
          textSoft: '#7a7a7a',
          textWeak: '#a3a3a3',
          accent: '#c96442',
          accentSoft: '#e8a78a',
          accentBg: '#fef4ef',
          success: '#5b8b5b',
          warning: '#c4904a',
          error: '#c0584b',
          // dark variants
          bgDark: '#1f1e1c',
          bgSoftDark: '#252422',
          cardDark: '#2c2b29',
          borderDark: '#3a3937',
          borderSoftDark: '#33322f',
          textDark: '#e8e6e1',
          textSoftDark: '#a3a09b',
          textWeakDark: '#6b6864',
          accentDark: '#d97757',
          accentSoftDark: '#a85a3d',
          accentBgDark: '#3d251a',
        },
      },
      borderRadius: {
        'claude-sm': '6px',
        'claude-md': '10px',
        'claude-lg': '14px',
        'claude-xl': '20px',
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        claude: [
          'Inter',
          '"Söhne"',
          '"Helvetica Neue"',
          '-apple-system',
          'BlinkMacSystemFont',
          'sans-serif',
        ],
      },
      animation: {
        'cursor-blink': 'cursor-blink 1s steps(2) infinite',
        'spinner-rotate': 'spin 1.2s linear infinite',
        'claude-pulse': 'claude-pulse 1.6s ease-in-out infinite',
      },
      keyframes: {
        'cursor-blink': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0' },
        },
        'claude-pulse': {
          '0%, 100%': { opacity: '0.45', transform: 'scale(0.92)' },
          '50%': { opacity: '1', transform: 'scale(1)' },
        },
      },
    },
  },
  plugins: [typography],
} satisfies Config
