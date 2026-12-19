import { defineConfig } from 'vitest/config';

// Relative base, so the build works from any folder (GitHub Pages serves it under /Firework-simulator/).
export default defineConfig({
  base: './',
  test: { environment: 'node' },
});
