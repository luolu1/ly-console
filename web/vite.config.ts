import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), '')
  const proxy = {
    '^/api(?:/|$)': {
      target: env.API_PROXY_TARGET || 'http://127.0.0.1:8080',
      changeOrigin: true,
      ws: true,
      timeout: 0,
      proxyTimeout: 0,
    },
  }
  return {
    cacheDir: '.vite',
    plugins: [react()],
    build: {
      rolldownOptions: {
        output: {
          // 依赖分包：降低首屏单 chunk 体积
          codeSplitting: {
            groups: [
              { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|react-router|scheduler)/ },
              { name: 'semi-vendor', test: /node_modules[\\/]@douyinfe/ },
              { name: 'echarts-vendor', test: /node_modules[\\/](echarts|zrender)/ },
            ],
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5174,
      host: '127.0.0.1',
      strictPort: true,
      proxy,
    },
    preview: {
      port: 5174,
      host: '127.0.0.1',
      strictPort: true,
      proxy,
    },
  }
})
