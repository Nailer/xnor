import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Which copy this build is: "web" (Vercel, with the gas helper) or "deweb" (stored on X Layer, talks only to
// X Layer's own nodes). index.html carries it so the DeWEB preflight can refuse a web build.
process.env.VITE_HOSTING ??= 'web';

/**
 * Link previews need the card image at an absolute address. With VITE_APP_URL set, index.html points at
 * <app>/og.png; without it, the image tags are left out rather than pointing nowhere.
 */
function shareCard(appUrl: string): Plugin {
  return {
    name: 'xnor-share-card',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        if (appUrl) return html.replaceAll('%VITE_APP_URL%', appUrl).replace('<!-- og:url -->', `<meta property="og:url" content="${appUrl}/" />`);
        return html.replace(/\s*<meta (?:property|name)="(?:og|twitter):image[^"]*"[^>]*>/g, '').replace('<!-- og:url -->', '');
      },
    },
  };
}

// Relative asset paths and a hash router: the same build runs on Vercel and on TapeOut DeWEB gateways.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const appUrl = (process.env.VITE_APP_URL ?? env.VITE_APP_URL ?? '').trim().replace(/\/$/, '');
  return {
    plugins: [react(), tailwindcss(), shareCard(appUrl)],
    base: './',
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 1200,
    },
    server: { port: 5174 },
    test: { include: ['src/**/*.test.ts'] },
  } as never;
});
