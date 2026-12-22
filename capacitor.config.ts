import type { CapacitorConfig } from '@capacitor/cli';
import app from './app.config.json';

const config: CapacitorConfig = {
  appId: app.appId,
  appName: app.appName,
  webDir: 'dist',
};

export default config;
