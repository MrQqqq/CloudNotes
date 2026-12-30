import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { pdfFontPlugin } from './scripts/pdfFonts.mjs'
export default defineConfig({
  plugins: [react(), pdfFontPlugin()],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4178' } },
  build: {
    chunkSizeWarningLimit: 950,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/@tiptap/') || id.includes('/node_modules/prosemirror-'))
            return 'editor'
        },
      },
    },
  },
})
