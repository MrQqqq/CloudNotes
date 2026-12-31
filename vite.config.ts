import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { pdfFontPlugin } from './scripts/pdfFonts.mjs'
export default defineConfig({
  plugins: [react(), pdfFontPlugin()],
  server: { host: '127.0.0.1', proxy: { '/api': 'http://127.0.0.1:4178' } },
  build: {
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 950,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/@tiptap/') || id.includes('/node_modules/prosemirror-'))
            return 'editor'
          if (id.includes('/node_modules/react-dom') || id.includes('/node_modules/react/')) return 'react'
          if (id.includes('/node_modules/lucide-react')) return 'icons'
          if (id.includes('/node_modules/katex')) return 'katex'
          if (id.includes('/node_modules/pdfmake')) return 'pdf'
          if (id.includes('/node_modules/docx')) return 'word'
          if (id.includes('/node_modules/unpdf') || id.includes('/node_modules/pdfjs')) return 'pdfjs'
        },
      },
    },
  },
})
