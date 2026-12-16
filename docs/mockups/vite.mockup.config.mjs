// Dev server for the mockups in this folder, on port 5174.
// http://localhost:5174 is not an origin the API accepts browser requests
// from, so this server sends the app's API calls through its own /v1 proxy.
import { mergeConfig } from 'vite';
import base from '../../vite.config.ts';

process.env.VITE_API_BASE_URL = 'http://localhost:5174/v1';

export default mergeConfig(base, {
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/v1': { target: 'https://api.chronas.org', changeOrigin: true } },
  },
});
