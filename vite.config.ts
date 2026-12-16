import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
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
