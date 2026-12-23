import './env.js';
import { serve } from '@hono/node-server';
import { AI_MOCK } from './ai.js';
import { createApp, runMaintenanceCleanup } from './app.js';
import { db } from './db.js';
import { ADMIN_PASSWORD_VALID } from './lib/session.js';

const app = createApp();

const cleanupTimer = setInterval(() => {
  try {
    runMaintenanceCleanup();
  } catch (err) {
    console.error('[maintenance] cleanup failed:', err);
  }
}, 3600_000);
cleanupTimer.unref();

const port = Number(process.env.PORT || 8787);
const server = serve({ fetch: app.fetch, port }, () => {
  console.log(
    `顺路服务已启动：http://localhost:${port}  AI ${AI_MOCK ? '模拟模式' : '已接入通义千问'}  地图 ${process.env.TMAP_KEY ? '已配置' : '未配置 Key'}`,
  );
  if (!ADMIN_PASSWORD_VALID) {
    console.warn('[security] 警告：未配置安全的 ADMIN_PASSWORD（或仍为默认值 change-me），/api/admin/login 已禁用。');
  }
});

let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] 收到 ${signal}，正在优雅停机…`);
  clearInterval(cleanupTimer);
  const forceTimer = setTimeout(() => {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    process.exit(1);
  }, 10_000);
  forceTimer.unref();
  server.close(() => {
    clearTimeout(forceTimer);
    try {
      db.close();
    } catch (err) {
      console.error('[server] close db failed:', err);
    }
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
