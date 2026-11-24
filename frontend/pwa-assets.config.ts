import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#1C271F' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#1C271F' } },
  },
  images: ['icon-source/logo.png'],
})
