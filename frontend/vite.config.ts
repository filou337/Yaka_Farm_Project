import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt', // bandeau « Mettre à jour » (UpdateBanner) : pas de rechargement en pleine saisie
      includeAssets: ['favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        id: '/',
        name: 'Yaka Farm',
        short_name: 'Yaka Farm',
        description: 'Suivi privé des finances, opérations et stocks de Yaka Farm.',
        lang: 'fr',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#EEE6D8',
        theme_color: '#EEE6D8',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Polices et logos (webp) compris : l'interface garde sa typographie et son logo hors ligne.
        globPatterns: ['**/*.{js,css,html,svg,png,webp,ico,woff2}'],
        // Seuls les fichiers statiques de l'interface sont mis en cache.
        // Les réponses /api ne passent jamais par le cache HTTP générique (Architecture §4).
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
      },
    }),
  ],
  server: {
    proxy: { '/api': 'http://localhost:8000' },
  },
})
