import path from 'node:path'
import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
    plugins: [basicSsl(), tailwindcss()],
    resolve: { alias: { '@': path.resolve(__dirname, './src') } },
    server:  {
        port:    10010,
        headers: {
            'Cross-Origin-Opener-Policy':   'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
        },
    },
    build: { target: 'esnext' },

    // Monaco 的 worker 需要特殊处理，见下文
})
