import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'

const sharedDir = fileURLToPath(new URL('../shared', import.meta.url))

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  server: {
    fs: {
      // The staged receipt parser lives in ../shared so the browser and the
      // Worker use the exact same rules.
      allow: ['..', sharedDir],
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        workspace: fileURLToPath(new URL('./workspace.html', import.meta.url)),
      },
    },
  },
})
