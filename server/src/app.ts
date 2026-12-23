import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { pruneGeoCaches } from './geo.js';
import { UPLOAD_DIR } from './image.js';
import { now, pruneRateLimitBuckets } from './lib/http.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { draftRoutes } from './routes/drafts.js';
import { geoRoutes } from './routes/geo.js';
import { issueActionRoutes } from './routes/issueActions.js';
import { issueRoutes } from './routes/issues.js';
import { reportRoutes } from './routes/report.js';

export function createApp(): Hono {
  const app = new Hono();

  // 限制 API 单次请求体体积（最大 16MB），防止超大 multipart 恶意撑爆内存
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: 16 * 1024 * 1024,
      onError: (c) => c.json({ error: '请求内容过大（最大 16MB）' }, 413),
    }),
  );
  // 开启 HTTP 响应压缩（gzip/deflate），减少大列表 JSON 与路线折线传输体积
  app.use('/api/*', compress());

  // 挂载模块化业务路由
  app.route('/', reportRoutes);
  app.route('/', authRoutes);
  app.route('/', geoRoutes);
  app.route('/', draftRoutes);
  app.route('/', issueRoutes);
  app.route('/', issueActionRoutes);
  app.route('/', adminRoutes);

  // 静态文件（禁止直接访问私有 drafts 目录；已发布图片和带内容哈希的构建产物启用长期强缓存）
  app.use('/uploads/drafts/*', async (c) => c.json({ error: '禁止直接访问草稿图片' }, 403));
  app.use('/uploads/*', async (c, next) => {
    await next();
    if (c.res.status === 200) {
      c.header('cache-control', 'public, max-age=31536000, immutable');
    }
  });
  app.use('/uploads/*', serveStatic({ root: path.relative(process.cwd(), path.resolve(UPLOAD_DIR, '..')) || '.' }));

  const WEB_DIST = path.resolve(import.meta.dirname, '../../web/dist');
  if (fs.existsSync(WEB_DIST)) {
    const root = path.relative(process.cwd(), WEB_DIST);
    app.use('/assets/*', async (c, next) => {
      await next();
      if (c.res.status === 200) {
        c.header('cache-control', 'public, max-age=31536000, immutable');
      }
    });
    // HTML 入口禁用强缓存，确保 WebView / 浏览器在每次发布后立刻热更新到最新构建
    app.use('/*', async (c, next) => {
      await next();
      if (c.res.status === 200 && !c.res.headers.get('cache-control')) {
        const ct = c.res.headers.get('content-type') || '';
        if (ct.includes('text/html')) {
          c.header('cache-control', 'no-cache');
        }
      }
    });
    app.use('/*', serveStatic({ root }));
    app.get('*', serveStatic({ root, path: 'index.html' }));
  }

  return app;
}

/** 定时清理过期草稿、过期会话、限流桶、地理缓存与超期无活跃记录的僵尸游客 */
export function runMaintenanceCleanup(): void {
  const t = now();
  const old = db.prepare('SELECT id, photo FROM drafts WHERE created_at < ?').all(t - 86400_000) as { id: string; photo: string }[];
  for (const d of old) {
    fs.rmSync(path.join(UPLOAD_DIR, d.photo), { force: true });
    db.prepare('DELETE FROM drafts WHERE id = ?').run(d.id);
  }
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(t);
  db.prepare('DELETE FROM report_cache WHERE created_at < ?').run(t - 86400_000);
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(t);
  db.prepare(
    `DELETE FROM users
     WHERE is_guest = 1 AND created_at < ?
       AND NOT EXISTS (SELECT 1 FROM issues i WHERE i.user_id = users.id)
       AND NOT EXISTS (SELECT 1 FROM issues ih WHERE ih.handler_user_id = users.id)
       AND NOT EXISTS (SELECT 1 FROM issues ip WHERE ip.pass_user_id = users.id)
       AND NOT EXISTS (SELECT 1 FROM drafts d WHERE d.user_id = users.id)
       AND NOT EXISTS (SELECT 1 FROM confirmations c WHERE c.user_id = users.id)
       AND NOT EXISTS (SELECT 1 FROM updates up WHERE up.user_id = users.id)`,
  ).run(t - 7 * 86400_000);
  pruneRateLimitBuckets(t);
  pruneGeoCaches(t);
}
