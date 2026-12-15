import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), tailwindcss()],
    // index.html is the app; scanner.html is the hidden window that detects faces.
    build: { rollupOptions: { input: { index: 'src/renderer/index.html', scanner: 'src/renderer/scanner.html' } } }
  }
})
