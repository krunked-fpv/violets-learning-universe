import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  test: {
    testTimeout: 20_000,
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          world: ['./src/world/frostcrystalIsland.ts', './src/world/voxelBuilder.ts'],
        },
      },
    },
  },
});
