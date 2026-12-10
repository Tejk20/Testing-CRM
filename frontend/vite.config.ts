import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'legacy-local-crm-redirect',
      configureServer(server) {
        if (server.config.server.port !== 5175) return
        server.middlewares.use((request, response) => {
          const incoming = new URL(request.url ?? '/', 'http://127.0.0.1:5175')
          response.writeHead(307, { Location: 'http://localhost:5174' + incoming.pathname + incoming.search })
          response.end()
        })
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
  },
})
