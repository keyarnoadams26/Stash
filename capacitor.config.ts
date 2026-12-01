import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.stash.app',
  appName: 'Stash',
  webDir: 'dist',
  server: {
    url: 'https://stash-main-adams-941d.vercel.app',
    cleartext: false,
    allowNavigation: ['stash-main-adams-941d.vercel.app', '*.vercel.app']
  }
}

export default config
