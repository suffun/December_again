import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [tailwindcss()],
  esbuild: { jsx: "automatic" },
  server: { proxy: { '/api': 'http://127.0.0.1:3001', '/socket.io': { target:'http://127.0.0.1:3001', ws:true } } },
})
