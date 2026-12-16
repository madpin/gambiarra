import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: { __FULL__: true },
  test: { include: ['src/**/*.test.ts', 'bridge/**/*.test.mjs', 'scripts/**/*.test.mjs'] },
})
