import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['src/**/*.test.ts', 'bridge/**/*.test.mjs', 'scripts/**/*.test.mjs'] },
})
