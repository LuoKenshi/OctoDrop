import { defineConfig } from 'vite';
import { devvit } from '@devvit/start/vite';

export default defineConfig({
  plugins: [
    devvit({
      server: { build: { sourcemap: false } },
      client: {
        build: {
          chunkSizeWarningLimit: 2000,
          sourcemap: false,
        },
      },
    }),
  ],
});

