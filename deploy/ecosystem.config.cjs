// ============================================================
// L'VENUS — PM2 Production Process Manager Config (Node.js 22+)
// Usage on VPS:
//   cd frontend && npm ci && npm run build && cd ..
//   pm2 start deploy/ecosystem.config.cjs
//   pm2 save && pm2 startup
// ============================================================

module.exports = {
  apps: [
    {
      name: 'lvenus-storefront',
      cwd: './frontend',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      instances: 1, // Single writer recommended for embedded SQLite WAL consistency
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: '3000',
        TRUST_PROXY_IP_HEADERS: 'true',
      },
    },
  ],
};
