import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { asilposDemo } from './demo/vite-plugin';
import { posEnv } from './shared/pos-env';

const API_PORT = Number(posEnv(process.env, 'PORT') ?? 4000);

/**
 * Açılış ekranı ilk karede (DESIGN.md §3 "Açılış ekranı"): derlenen biçem dosyası sayfanın çizimini bekletmez. Açılış
 * ekranı index.html'in kendi satır içi biçemiyle çizilir; uygulamanın biçemi önden yüklenir, yüklenince uygulanır.
 * React bu arada ekranın altında çizer, açılış ekranı biçem yerine oturmadan kalkmaz (src/lib/acilis.ts bicemHazir).
 * Biçem yüklenemezse index.html'in betiği "AsilPOS açılamadı" ve Yeniden dene gösterir
 */
export function acilisBicemi(): Plugin {
  return {
    name: 'asilpos-acilis-bicemi',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/<link rel="stylesheet"( crossorigin)? href="([^"]+\.css)">/g, `<link rel="preload" as="style"$1 href="$2" onload="this.onload=null;this.rel='stylesheet'">`),
    },
  };
}

export default defineConfig(({ mode }) => {
  // Tarayıcı demosu (docs/DEMO.md): sunucu da pakete girer, /demo altında yayınlanır
  const demo = mode === 'demo';
  return {
    base: demo ? '/demo/' : '/',
    plugins: [react(), tailwindcss(), asilposDemo({ server: demo, builtins: demo }), acilisBicemi()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
      },
    },
    server: {
      host: true,
      port: 5173,
      proxy: {
        '/api': { target: `http://localhost:${API_PORT}` },
        '/uploads': { target: `http://localhost:${API_PORT}` },
      },
    },
    build: {
      outDir: demo ? 'dist/web/demo' : 'dist/web',
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
    },
  };
});
