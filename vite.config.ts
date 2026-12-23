/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type ConfigEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const CLIENT_KEY_NAME = 'VITE_TOSSPAYMENTS_CLIENT_KEY'
const SECRET_KEY = /^(test|live)_g?sk_/

/** `VITE_` 값은 번들에 그대로 들어가므로 잘못된 결제 키가 있으면 멈춘다. 오류에 키 값은 적지 않는다. */
function checkPaymentKeys({ command, mode }: ConfigEnv) {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_')
  for (const [name, value] of Object.entries(env)) {
    if (SECRET_KEY.test(value)) throw new Error(`${name}에 결제사 시크릿 키를 넣을 수 없습니다.`)
  }
  const clientKey = env[CLIENT_KEY_NAME] ?? ''
  if (command === 'build' && mode !== 'development' && clientKey !== '' && !clientKey.startsWith('live_gck_')) {
    throw new Error(`${CLIENT_KEY_NAME}에는 운영용 결제창 클라이언트 키만 넣을 수 있습니다.`)
  }
}

export default defineConfig((configEnv) => {
  checkPaymentKeys(configEnv)
  return {
    plugins: [react(), tailwindcss()],
    base: '/',
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:8080',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
      },
    },
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{ts,tsx}'],
      setupFiles: ['src/test/setup.ts'],
    },
  }
})
