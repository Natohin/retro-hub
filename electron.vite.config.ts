import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const alias = { '@shared': resolve('src/shared') }

/** Le script en ligne n'est utile qu'au rechargement à chaud : la version compilée l'interdit. */
const strictCsp = {
  name: 'strict-csp', apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace("script-src 'self' 'unsafe-inline'", "script-src 'self'").replace("connect-src 'self' ws:", "connect-src 'self'")
}

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: resolve('src/main/index.ts') } } },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts'), plugin: resolve('src/preload/plugin.ts') },
        // Un preload « sandbox » doit être en CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias },
    plugins: [react(), strictCsp],
    build: { rollupOptions: { input: { index: resolve('src/renderer/index.html'), overlay: resolve('src/renderer/overlay.html') } } }
  }
})
