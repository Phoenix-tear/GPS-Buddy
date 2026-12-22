import type { CapacitorConfig } from '@capacitor/cli';
import app from './app.config.json';

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.appName,
  webDir: 'dist',
  backgroundColor: '#07111f',
  plugins: { SystemBars: { initialViewportFitValueHint: 'cover', style: 'DARK' } },
};

export default config;
