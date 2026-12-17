import { Hono } from 'hono';
import { hashPassword, safeEqual } from '../auth.js';
import { db, type IssueRow } from '../db.js';
import { clientIp, now, rateLimit } from '../lib/http.js';
import { ISSUE_SELECT, publicIssue } from '../lib/issues.js';
import { ADMIN_PASSWORD, ADMIN_PASSWORD_VALID, createAdminSession, isAdmin } from '../lib/session.js';

export const adminRoutes = new Hono();

adminRoutes.post('/api/admin/login', async (c) => {
  if (!ADMIN_PASSWORD_VALID) {
    return c.json({ error: '服务端尚未配置安全的管理密码（ADMIN_PASSWORD），管理后台密码登录已禁用' }, 503);
  }
  if (!rateLimit(`admin:${clientIp(c)}`, 10, 600_000)) return c.json({ error: '尝试次数过多，请 10 分钟后再试' }, 429);
  const { password } = await c.req.json().catch(() => ({}));
  if (!safeEqual(String(password || ''), ADMIN_PASSWORD)) return c.json({ error: '密码错误' }, 401);
  return c.json({ token: createAdminSession() });
});

adminRoutes.post('/api/admin/logout', (c) => {
  const token = c.req.header('x-admin-token');
  if (token) db.prepare('DELETE FROM admin_sessions WHERE token = ?').run(token);
  return c.json({ ok: true });
});

adminRoutes.get('/api/admin/issues', (c) => {
  if (!isAdmin(c)) return c.json({ error: '无权限' }, 401);
  const rows = db.prepare(`${ISSUE_SELECT} ORDER BY i.created_at DESC LIMIT 500`).all() as IssueRow[];
  return c.json(rows.map(publicIssue));
});

adminRoutes.patch('/api/admin/issues/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: '无权限' }, 401);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.hidden === 'boolean') db.prepare('UPDATE issues SET hidden = ? WHERE id = ?').run(body.hidden ? 1 : 0, c.req.param('id'));
  if (['pending', 'reported', 'fixed'].includes(body.status)) {
    db.prepare('UPDATE issues SET status = ?, updated_at = ? WHERE id = ?').run(body.status, now(), c.req.param('id'));
  }
  db.prepare('DELETE FROM report_cache').run();
  return c.json({ ok: true });
});

adminRoutes.get('/api/admin/users', (c) => {
  if (!isAdmin(c)) return c.json({ error: '无权限' }, 401);
  const rows = db
    .prepare(
      `SELECT u.id, u.nickname, u.role, u.is_guest AS isGuest, (u.password_hash <> '') AS hasPassword, u.created_at AS createdAt,
        (SELECT COUNT(*) FROM issues i WHERE i.user_id = u.id AND i.hidden = 0) AS issues
       FROM users u ORDER BY u.created_at DESC LIMIT 200`,
    )
    .all();
  return c.json(rows);
});

adminRoutes.patch('/api/admin/users/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: '无权限' }, 401);
  const target = db.prepare('SELECT is_guest FROM users WHERE id = ?').get(c.req.param('id')) as { is_guest: number } | undefined;
  if (!target) return c.json({ error: '用户不存在' }, 404);
  if (target.is_guest) return c.json({ error: '临时访客账号不能设为管理员' }, 400);
  const body = await c.req.json().catch(() => ({}));
  if (body.role === 'admin' || body.role === 'user') {
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, c.req.param('id'));
  }
  return c.json({ ok: true });
});

adminRoutes.post('/api/admin/users/:id/reset-password', async (c) => {
  if (!isAdmin(c)) return c.json({ error: '无权限' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const next = String(body.newPassword || '').trim();
  if (next.length < 6 || next.length > 64) return c.json({ error: '新密码需为 6–64 位' }, 400);
  const user = db.prepare('SELECT id, is_guest FROM users WHERE id = ?').get(c.req.param('id')) as { id: string; is_guest: number } | undefined;
  if (!user) return c.json({ error: '用户不存在' }, 404);
  if (user.is_guest) return c.json({ error: '临时访客账号无需重置密码' }, 400);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), c.req.param('id'));
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(c.req.param('id'));
  return c.json({ ok: true });
});
