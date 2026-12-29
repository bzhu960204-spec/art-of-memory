import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ mode }) => {
  // `--mode mobile` loads .env.mobile (VITE_TARGET=mobile): the Capacitor app talks to on-device SQLite instead of the backend
  const mobile = loadEnv(mode, process.cwd(), 'VITE_').VITE_TARGET === 'mobile'
  return {
    plugins: [react()],
    resolve: {
      alias: {
        '#api-impl': fileURLToPath(new URL(`./src/api/${mobile ? 'local/index.js' : 'remote.js'}`, import.meta.url)),
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: './src/test/setup.js',
    },
    server: {
      port: parseInt(process.env.PORT) || 5173,
      proxy: mobile ? undefined : {
        '/api': {
          target: process.env.VITE_API_TARGET || 'http://localhost:8080',
          changeOrigin: true
        }
      }
    }
  }
})
