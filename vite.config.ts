import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // GitHub Pages serves the site from /<repo name>/.
  base: '/rv-lab/',
  plugins: [react()],
  test: {
    projects: [
      { extends: true, test: { name: 'fast', include: ['tests/{unit,golden}/**/*.test.{ts,tsx}'] } },
      { extends: true, test: { name: 'slow', include: ['tests/{lockstep,fuzz}/**/*.test.ts'] } },
    ],
  },
})
