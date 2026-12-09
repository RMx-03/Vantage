import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
    pool: 'forks',
    // A developer's .env must not switch the report-modes flag on under the legacy workspace tests.
    env: { VITE_RESEARCH_REPORT_MODES_ENABLED: 'false' },
    // Typing tests run ~1 s alone; a loaded CI runner stretches them past the 5 s default.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/api/researchRuns.ts', 'src/features/research/**/*.{ts,tsx}'],
      thresholds: { branches: 85, lines: 80, functions: 80 },
    },
  },
})
