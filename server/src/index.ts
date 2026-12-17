import './env.js';
import { serve } from '@hono/node-server';
import { AI_MOCK } from './ai.js';
import { createApp, runMaintenanceCleanup } from './app.js';
import { ADMIN_PASSWORD_VALID } from './lib/session.js';

const app = createApp();

setInterval(runMaintenanceCleanup, 3600_000).unref();

const port = Number(process.env.PORT || 8787);
serve({ fetch: app.fetch, port }, () => {
  console.log(
    `顺路服务已启动：http://localhost:${port}  AI ${AI_MOCK ? '模拟模式' : '已接入通义千问'}  地图 ${process.env.TMAP_KEY ? '已配置' : '未配置 Key'}`,
  );
  if (!ADMIN_PASSWORD_VALID) {
    console.warn('[security] 警告：未配置安全的 ADMIN_PASSWORD（或仍为默认值 change-me），/api/admin/login 已禁用。');
  }
});
