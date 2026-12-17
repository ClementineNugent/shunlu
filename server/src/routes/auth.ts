import { Hono } from 'hono';
import { hashPassword, newToken, verifyPassword } from '../auth.js';
import { db, POINTS_SQL, type IssueRow, type User } from '../db.js';
import {
  clientIp,
  createGuestNickname,
  GUEST_ANALYZE_HOURLY,
  GUEST_DAILY_ISSUES,
  now,
  rateLimit,
  uid,
  validNickname,
} from '../lib/http.js';
import { computeBadges, ISSUE_SELECT, levelOf, publicIssue } from '../lib/issues.js';
import { createSession, getUser } from '../lib/session.js';

export const authRoutes = new Hono();

authRoutes.post('/api/auth/register', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const check = validNickname(body.nickname);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const password = String(body.password || '');
  if (password.length < 6 || password.length > 64) return c.json({ error: '请设置 6–64 位登录密码' }, 400);
  if (!rateLimit(`reg:${clientIp(c)}`, 15, 3600_000)) return c.json({ error: '注册太频繁，请稍后再试' }, 429);

  const dup = db.prepare('SELECT id FROM users WHERE LOWER(nickname) = LOWER(?)').get(check.value);
  if (dup) return c.json({ error: '该昵称已被使用，如果是你的账号请切换「登录」', code: 'NICKNAME_TAKEN' }, 409);

  const id = uid();
  const token = newToken();
  const t = now();
  try {
    db.prepare('INSERT INTO users (id, token, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      id,
      token,
      check.value,
      hashPassword(password),
      'user',
      t,
    );
  } catch {
    return c.json({ error: '该昵称已被使用，请换一个昵称或直接登录', code: 'NICKNAME_TAKEN' }, 409);
  }
  const sessionToken = createSession(id);
  return c.json({ id, token: sessionToken, nickname: check.value, role: 'user', hasPassword: true, isGuest: false });
});

authRoutes.post('/api/auth/login', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const name = String(body.nickname || '').trim();
  const password = String(body.password || '');
  if (!name || !password) return c.json({ error: '请填写昵称和密码' }, 400);
  if (!rateLimit(`login:${clientIp(c)}:${name.toLowerCase()}`, 10, 600_000)) {
    return c.json({ error: '尝试次数过多，请 10 分钟后再试' }, 429);
  }

  const user = db.prepare('SELECT * FROM users WHERE LOWER(nickname) = LOWER(?)').get(name) as User | undefined;
  if (!user) return c.json({ error: '昵称或密码错误' }, 401);
  if (user.is_guest) {
    return c.json({ error: '该昵称是临时访客账号，请在原设备点击「升级正式账号」设置昵称与密码' }, 400);
  }
  if (!user.password_hash) {
    return c.json({ error: '该昵称尚未设置密码，请在原设备的「我的」里设置密码后再跨设备登录' }, 400);
  }
  if (!verifyPassword(password, user.password_hash)) return c.json({ error: '昵称或密码错误' }, 401);

  const sessionToken = createSession(user.id);
  return c.json({ id: user.id, token: sessionToken, nickname: user.nickname, role: user.role, hasPassword: true, isGuest: false });
});

authRoutes.post('/api/auth/guest', (c) => {
  const existing = getUser(c);
  if (existing) {
    return c.json({
      id: existing.id,
      token: c.req.header('x-user-token') || '',
      nickname: existing.nickname,
      role: existing.role,
      hasPassword: !!existing.password_hash,
      isGuest: !!existing.is_guest,
    });
  }
  if (!rateLimit(`guest:${clientIp(c)}`, 20, 3600_000)) {
    return c.json({ error: '访客创建过于频繁，请稍后再试或直接注册正式账号' }, 429);
  }
  const id = uid();
  const token = newToken();
  const nickname = createGuestNickname();
  const t = now();
  db.prepare('INSERT INTO users (id, token, nickname, password_hash, role, is_guest, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    id,
    token,
    nickname,
    '',
    'user',
    1,
    t,
  );
  const sessionToken = createSession(id);
  return c.json({ id, token: sessionToken, nickname, role: 'user', hasPassword: false, isGuest: true });
});

authRoutes.post('/api/auth/upgrade', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (!user.is_guest) return c.json({ error: '当前已是正式账号' }, 400);
  const body = await c.req.json().catch(() => ({}));
  const check = validNickname(body.nickname);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const password = String(body.password || '');
  if (password.length < 6 || password.length > 64) return c.json({ error: '请设置 6–64 位登录密码' }, 400);
  if (!rateLimit(`reg:${clientIp(c)}`, 15, 3600_000)) return c.json({ error: '操作太频繁，请稍后再试' }, 429);

  const dup = db.prepare('SELECT id FROM users WHERE LOWER(nickname) = LOWER(?) AND id <> ?').get(check.value, user.id);
  if (dup) return c.json({ error: '该昵称已被使用，请换一个昵称或切换「已有账号登录」', code: 'NICKNAME_TAKEN' }, 409);

  try {
    db.prepare('UPDATE users SET nickname = ?, password_hash = ?, is_guest = 0 WHERE id = ?').run(
      check.value,
      hashPassword(password),
      user.id,
    );
  } catch {
    return c.json({ error: '该昵称已被使用，请换一个昵称', code: 'NICKNAME_TAKEN' }, 409);
  }
  return c.json({ id: user.id, nickname: check.value, role: user.role, hasPassword: true, isGuest: false });
});

authRoutes.post('/api/auth/logout', (c) => {
  const token = c.req.header('x-user-token');
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  return c.json({ ok: true });
});

authRoutes.post('/api/users', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const check = validNickname(body.nickname);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const password = String(body.password || '');
  if (password.length < 6) return c.json({ error: '请设置至少 6 位密码以保护你的账号' }, 400);
  if (!rateLimit(`reg:${clientIp(c)}`, 15, 3600_000)) return c.json({ error: '操作太频繁，请稍后再试' }, 429);
  const dup = db.prepare('SELECT id FROM users WHERE LOWER(nickname) = LOWER(?)').get(check.value);
  if (dup) return c.json({ error: '该昵称已被使用，请换一个昵称或直接登录', code: 'NICKNAME_TAKEN' }, 409);

  const id = uid();
  const token = newToken();
  const t = now();
  db.prepare('INSERT INTO users (id, token, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    token,
    check.value,
    hashPassword(password),
    'user',
    t,
  );
  const sessionToken = createSession(id);
  return c.json({ id, token: sessionToken, nickname: check.value, role: 'user', hasPassword: true, isGuest: false });
});

authRoutes.get('/api/me', (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  const stats = db
    .prepare(
      `SELECT ${POINTS_SQL} AS points,
        (SELECT COUNT(*) FROM issues i WHERE i.user_id = u.id AND i.hidden = 0) AS issues,
        (SELECT COUNT(*) FROM issues i WHERE i.user_id = u.id AND i.hidden = 0 AND i.status = 'fixed') AS fixed,
        (SELECT COUNT(*) FROM confirmations c JOIN issues i ON i.id = c.issue_id WHERE i.user_id = u.id AND i.hidden = 0) AS confirmed,
        (SELECT COUNT(*) FROM confirmations c JOIN issues i ON i.id = c.issue_id WHERE c.user_id = u.id AND i.hidden = 0) AS helped,
        (SELECT COUNT(*) FROM updates up JOIN issues i ON i.id = up.issue_id WHERE up.user_id = u.id AND up.type IN ('fixed','recheck','fixed_claim') AND i.hidden = 0) AS rechecks,
        (SELECT COUNT(DISTINCT city) FROM issues i WHERE i.user_id = u.id AND i.hidden = 0 AND i.city <> '') AS cities
      FROM users u WHERE u.id = ?`,
    )
    .get(user.id) as Record<string, number>;

  const mine = db
    .prepare(`${ISSUE_SELECT} WHERE i.user_id = ? AND i.hidden = 0 ORDER BY i.created_at DESC LIMIT 100`)
    .all(user.id) as IssueRow[];

  const seq = user.is_guest
    ? 0
    : (
        db
          .prepare('SELECT COUNT(*) AS n FROM users WHERE is_guest = 0 AND (created_at < ? OR (created_at = ? AND id <= ?))')
          .get(user.created_at, user.created_at, user.id) as { n: number }
      ).n;

  const todayIssues = user.is_guest
    ? (
        db.prepare('SELECT COUNT(*) AS n FROM issues WHERE user_id = ? AND created_at > ?').get(user.id, now() - 86400_000) as {
          n: number;
        }
      ).n
    : 0;

  return c.json({
    id: user.id,
    seq,
    nickname: user.nickname,
    role: user.role,
    hasPassword: !!user.password_hash,
    isGuest: !!user.is_guest,
    guestQuota: user.is_guest ? { dailyIssueLimit: GUEST_DAILY_ISSUES, todayIssues, analyzeHourlyLimit: GUEST_ANALYZE_HOURLY } : null,
    stats,
    level: levelOf(stats.points),
    badges: computeBadges(stats),
    issues: mine.map(publicIssue),
  });
});

authRoutes.patch('/api/me', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.is_guest) return c.json({ error: '访客账号请通过「升级正式账号」同时设置昵称和密码' }, 403);
  const { nickname } = await c.req.json().catch(() => ({}));
  const check = validNickname(nickname);
  if (!check.ok) return c.json({ error: check.error }, 400);
  const dup = db.prepare('SELECT id FROM users WHERE LOWER(nickname) = LOWER(?) AND id <> ?').get(check.value, user.id);
  if (dup) return c.json({ error: '该昵称已被其他用户使用，请换一个', code: 'NICKNAME_TAKEN' }, 409);
  db.prepare('UPDATE users SET nickname = ? WHERE id = ?').run(check.value, user.id);
  return c.json({ ok: true, nickname: check.value });
});

authRoutes.post('/api/me/password', async (c) => {
  const user = getUser(c);
  if (!user) return c.json({ error: '未登录' }, 401);
  if (user.is_guest) return c.json({ error: '访客账号请通过「升级正式账号」同时设置昵称和密码' }, 403);
  const { oldPassword, newPassword } = await c.req.json().catch(() => ({}));
  const next = String(newPassword || '');
  if (next.length < 6 || next.length > 64) return c.json({ error: '新密码需为 6–64 位' }, 400);
  if (user.password_hash && !verifyPassword(String(oldPassword || ''), user.password_hash)) {
    return c.json({ error: '原密码不正确' }, 400);
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(next), user.id);
  return c.json({ ok: true });
});
