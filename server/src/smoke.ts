// 安全、权限与核心流程全链路测试：npm run smoke -w server（需先启动本地服务）
import assert from 'node:assert/strict';
import sharp from 'sharp';

const BASE = process.env.BASE || 'http://localhost:8787';
let token = '';

async function rawCall(path: string, init: RequestInit & { json?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (token) headers['x-user-token'] = token;
  let body = init.body;
  if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  const res = await fetch(BASE + path, { ...init, headers, body });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : null;
  return { status: res.status, data };
}

async function ok(path: string, init: RequestInit & { json?: unknown } = {}) {
  const r = await rawCall(path, init);
  if (r.status >= 400) throw new Error(`${path} → ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

const img = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#c9b27c' } }).jpeg().toBuffer();
const form = (fields: Record<string, string | Blob>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
};

const tag = String(Date.now()).slice(-5);
const nameA = `Alice_${tag}`;
const nameB = `Bob_${tag}`;
const nameC = `Carol_${tag}`;

// 1. 注册 + 重名拦截（含大小写不敏感）
const uA = await ok('/api/auth/register', { method: 'POST', json: { nickname: nameA, password: 'pass1234' } });
const dup = await rawCall('/api/auth/register', { method: 'POST', json: { nickname: nameA.toLowerCase(), password: 'pass9999' } });
assert.equal(dup.status, 409, '重名注册必须返回 409');

// 2. 登录密码校验
const badLogin = await rawCall('/api/auth/login', { method: 'POST', json: { nickname: nameA, password: 'wrong' } });
assert.equal(badLogin.status, 401, '错误密码必须返回 401');
const goodLogin = await ok('/api/auth/login', { method: 'POST', json: { nickname: nameA, password: 'pass1234' } });
token = goodLogin.token;

// 3. 私有草稿隔离校验
const a = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const ownPhoto = await rawCall(a.photo);
assert.equal(ownPhoto.status, 200, '本人可查看私有草稿图');
const uB = await ok('/api/auth/register', { method: 'POST', json: { nickname: nameB, password: 'pass1234' } });
token = uB.token;
const otherPhoto = await rawCall(a.photo);
assert.equal(otherPhoto.status, 403, '他人不得查看私有草稿图');

// 4. 改昵称重名拦截
const dupRename = await rawCall('/api/me', { method: 'PATCH', json: { nickname: nameA } });
assert.equal(dupRename.status, 409, '改名不能冒用他人昵称');

// 5. 提交问题 + 防绕过审核校验（附带伪造 image 不得替换审核原图，且 manualRegions 服务端叠加生效）+ 所有权删除校验
token = uA.token;
const spoofImg = await sharp({ create: { width: 200, height: 200, channels: 3, background: '#ff0000' } }).jpeg().toBuffer();
const created = await ok('/api/issues', {
  method: 'POST',
  body: form({
    draftId: a.draftId,
    lat: '39.9087',
    lng: '116.3975',
    address: '北京市东城区测试路 1 号',
    city: '北京市',
    district: '东城区',
    image: new Blob([spoofImg], { type: 'image/jpeg' }),
    manualRegions: JSON.stringify([{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }]),
  }),
});
const createdDetail = await ok(`/api/issues/${created.id}`);
const savedPhotoRes = await fetch(BASE + createdDetail.photo);
assert.equal(savedPhotoRes.status, 200, '已发布照片应可访问');
const savedMeta = await sharp(Buffer.from(await savedPhotoRes.arrayBuffer())).metadata();
assert.equal(savedMeta.width, 1200, '前端附带的伪造 image 不得替换服务端审核原图');
assert.equal(savedMeta.height, 900, '服务端手动叠加马赛克后应保持原图尺寸');

// 5.1 编辑问题应同步重生成反映文本
const patched = await ok(`/api/issues/${created.id}`, {
  method: 'PATCH',
  json: { title: '编辑后盲道破损标题', description: '编辑后详细现场说明', severity: 3 },
});
assert.ok(String(patched.reportText || '').includes('编辑后盲道破损标题'), '编辑问题后必须同步更新反映文本');

token = uB.token;
const stealDel = await rawCall(`/api/issues/${created.id}`, { method: 'DELETE' });
assert.equal(stealDel.status, 403, '他人不得删除问题点');

// 6. 防恶意标已整改：第 1 位路人仅记录待二次确认，第 2 位市民确认后才变 fixed；24h 内禁止重复刷复查
const claim1 = await ok(`/api/issues/${created.id}/updates`, {
  method: 'POST',
  body: form({ type: 'fixed', photo: new Blob([img], { type: 'image/jpeg' }) }),
});
assert.notEqual(claim1.status, 'fixed', '单名非发布者不能直接把状态置为 fixed');
const spam = await rawCall(`/api/issues/${created.id}/updates`, {
  method: 'POST',
  body: form({ type: 'recheck', photo: new Blob([img], { type: 'image/jpeg' }) }),
});
assert.equal(spam.status, 429, '24h 内同一用户不能重复刷复查');

const uC = await ok('/api/auth/register', { method: 'POST', json: { nickname: nameC, password: 'pass1234' } });
token = uC.token;
const claim2 = await ok(`/api/issues/${created.id}/updates`, {
  method: 'POST',
  body: form({ type: 'fixed', photo: new Blob([img], { type: 'image/jpeg' }) }),
});
assert.equal(claim2.status, 'fixed', '满 2 位市民确认后应正式变为 fixed');
const meCBeforeDel = await ok('/api/me');
assert.equal(meCBeforeDel.stats.points, 20, '复查确认应获得 20 积分');

// 7. 原发布者有权删除自己的问题点；删除后该问题上的复查积分应同步剔除
token = uA.token;
await ok(`/api/issues/${created.id}`, { method: 'DELETE' });
const gone = await rawCall(`/api/issues/${created.id}`);
assert.equal(gone.status, 404, '删除后应不可见');
token = uC.token;
const meCAfterDel = await ok('/api/me');
assert.equal(meCAfterDel.stats.points, 0, '已下架/删除问题上的复查积分不得保留');

// 7.1 弱默认密码 change-me 不得登录管理后台
const weakAdmin = await rawCall('/api/admin/login', { method: 'POST', json: { password: 'change-me' } });
assert.notEqual(weakAdmin.status, 200, '默认密码 change-me 不得允许登录管理后台');

// 8. 游客分层权限全链路测试
token = '';
const guest = await ok('/api/auth/guest', { method: 'POST' });
assert.equal(guest.isGuest, true, '游客创建必须标记 isGuest = true');
token = guest.token;
const guestAgain = await ok('/api/auth/guest', { method: 'POST' });
assert.equal(guestAgain.id, guest.id, '携带已有 token 再次请求游客登录应幂等复用');

// 8.1 示例图试玩：可识别 + 预览 12345 文本，但禁止写入公共地图
const demoRes = await ok('/api/analyze', {
  method: 'POST',
  body: form({ image: new Blob([img], { type: 'image/jpeg' }), demo: '1' }),
});
assert.equal(demoRes.isDemo, true, '示例图草稿应返回 isDemo = true');
const previewRes = await ok(`/api/drafts/${demoRes.draftId}/preview-report`, {
  method: 'POST',
  json: { title: '示例盲道被占', address: '示例路段' },
});
assert.ok(previewRes.reportText.includes('【姓名】'), '示例图应能正常预览生成 12345 反映文本');
const demoPublish = await rawCall('/api/issues', {
  method: 'POST',
  body: form({ draftId: demoRes.draftId, lat: '39.9087', lng: '116.3975', address: '示例路段', city: '北京市', district: '东城区' }),
});
assert.equal(demoPublish.status, 400, '示例图试玩草稿不得写入公共地图');

// 8.2 游客每日限发 3 条真实标记，第 4 条触发 429；且游客不计入排行榜
const guestIssueIds: string[] = [];
for (let i = 0; i < 3; i++) {
  const ga = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
  const gi = await ok('/api/issues', {
    method: 'POST',
    body: form({ draftId: ga.draftId, lat: '39.9087', lng: '116.3975', address: `访客测试路 ${i + 1} 号`, city: '北京市', district: '东城区' }),
  });
  guestIssueIds.push(gi.id);
}
const ga4 = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const gi4 = await rawCall('/api/issues', {
  method: 'POST',
  body: form({ draftId: ga4.draftId, lat: '39.9087', lng: '116.3975', address: '访客测试路 4 号', city: '北京市', district: '东城区' }),
});
assert.equal(gi4.status, 429, '访客每日最多只能发布 3 条真实标记');

// 8.3 访客每小时最多 5 次 AI 识别（上面已用 1 次 demo + 4 次真实 = 5 次），第 6 次必须 429
const ga6 = await rawCall('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
assert.equal(ga6.status, 429, '访客每小时最多只能体验 5 次 AI 识别');

// 8.4 访客不计入体检官排行榜
const lbBefore = await ok('/api/leaderboard');
assert.equal(
  lbBefore.users.some((u: any) => u.id === guest.id),
  false,
  '访客不得出现在体检官排行榜中',
);

// 8.5 访客可点「我也遇到」与提交复查，但不计入「2 人自动结案」权重
token = uA.token;
const a2 = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const targetIssue = await ok('/api/issues', {
  method: 'POST',
  body: form({ draftId: a2.draftId, lat: '39.9087', lng: '116.3975', address: '北京市东城区复查测试路', city: '北京市', district: '东城区' }),
});
token = uB.token;
await ok(`/api/issues/${targetIssue.id}/updates`, {
  method: 'POST',
  body: form({ type: 'fixed', photo: new Blob([img], { type: 'image/jpeg' }) }),
});
token = guest.token;
await ok(`/api/issues/${targetIssue.id}/confirm`, { method: 'POST' });
const guestFixed = await ok(`/api/issues/${targetIssue.id}/updates`, {
  method: 'POST',
  body: form({ type: 'fixed', photo: new Blob([img], { type: 'image/jpeg' }) }),
});
assert.notEqual(guestFixed.status, 'fixed', '访客复查不得触发自动结案变为 fixed');

// 8.6 访客一键转正：继承全部积分与标记并立即上榜
const upgradedName = `GuestUp_${tag}`;
const up = await ok('/api/auth/upgrade', { method: 'POST', json: { nickname: upgradedName, password: 'pass1234' } });
assert.equal(up.isGuest, false, '转正后应为正式账号');
const lbAfter = await ok('/api/leaderboard');
assert.equal(
  lbAfter.users.some((u: any) => u.id === guest.id && u.nickname === upgradedName),
  true,
  '访客转正后应继承积分并出现在排行榜中',
);

// 清理第 8 节创建的记录
token = guest.token;
for (const gid of guestIssueIds) await ok(`/api/issues/${gid}`, { method: 'DELETE' });
token = uA.token;
await ok(`/api/issues/${targetIssue.id}`, { method: 'DELETE' });

// 9. 50 米内同位置防重复检测 + 废弃草稿清理
token = uA.token;
const dupDraftA = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const dupIssue = await ok('/api/issues', {
  method: 'POST',
  body: form({
    draftId: dupDraftA.draftId,
    lat: '39.9200',
    lng: '116.4100',
    address: '北京市朝阳区校门口盲道',
    city: '北京市',
    district: '朝阳区',
    category: '盲道被占用',
    title: '校门口单车占压盲道',
  }),
});
token = uB.token;
const nearbyHit = await ok('/api/issues/nearby?lat=39.92015&lng=116.4101&radius=50&category=%E7%9B%B2%E9%81%93%E8%A2%AB%E5%8D%A0%E7%94%A8');
assert.ok(nearbyHit.items.some((x: any) => x.id === dupIssue.id && x.sameCategory === true && x.distanceMeters <= 50), '50 米内必须检测到已有同类路障');
const nearbyMiss = await ok('/api/issues/nearby?lat=39.9250&lng=116.4100&radius=50');
assert.equal(nearbyMiss.items.some((x: any) => x.id === dupIssue.id), false, '超出 50 米不得误报为重复');
const unusedDraft = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
await ok(`/api/drafts/${unusedDraft.draftId}`, { method: 'DELETE' });
const goneDraft = await rawCall(unusedDraft.photo);
assert.equal(goneDraft.status, 404, '删除未使用草稿后草稿图应返回 404');

// 10. AI 前后对比验真：上传清理后的新场景图，正式市民触发「AI 核验已整改」徽章
const cleanImg = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#1e3a5f' } }).jpeg().toBuffer();
const verifiedRes = await ok(`/api/issues/${dupIssue.id}/updates`, {
  method: 'POST',
  body: form({ type: 'fixed', photo: new Blob([cleanImg], { type: 'image/jpeg' }) }),
});
assert.equal(verifiedRes.status, 'fixed', 'AI 前后对比高置信度通过后应直接标为已整改');
assert.equal(verifiedRes.aiVerifiedFixed, true, '必须返回 aiVerifiedFixed = true');
const verifiedDetail = await ok(`/api/issues/${dupIssue.id}`);
assert.equal(verifiedDetail.aiVerifiedFixed, true, '详情接口必须返回 AI 核验已整改状态');
assert.ok(String(verifiedDetail.aiVerifyNote || '').length > 0, '详情接口应包含 AI 对比结论');
const nearbyAfterFixed = await ok('/api/issues/nearby?lat=39.92015&lng=116.4101&radius=50');
assert.equal(nearbyAfterFixed.items.some((x: any) => x.id === dupIssue.id), false, '已整改点位不得再触发防重复提醒');

// 11. 出门前查「这一路顺不顺」：先获取真实步行路线，再在沿途 30%/70% 处放置两类路障进行端到端排查验证
const baseRoute = await ok('/api/route/check', {
  method: 'POST',
  json: {
    from: { lat: 39.9300, lng: 116.4200 },
    to: { lat: 39.9390, lng: 116.4200 },
    profile: 'all',
  },
});
assert.ok(Array.isArray(baseRoute.polyline) && baseRoute.polyline.length >= 2, '应返回步行路线折线');
assert.ok(baseRoute.distanceMeters >= 500, '路线距离应合理');
const pt1 = baseRoute.polyline[Math.floor(baseRoute.polyline.length * 0.3)] || baseRoute.polyline[0];
const pt2 = baseRoute.polyline[Math.floor(baseRoute.polyline.length * 0.7)] || baseRoute.polyline[baseRoute.polyline.length - 1];

token = uA.token;
const rDraft1 = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const rIssue1 = await ok('/api/issues', {
  method: 'POST',
  body: form({
    draftId: rDraft1.draftId,
    lat: String(pt1.lat),
    lng: String(pt1.lng),
    address: '路线测试路前段',
    city: '北京市',
    district: '朝阳区',
    category: '盲道被占用',
    title: '盲道被共享单车占压',
  }),
});
const rDraft2 = await ok('/api/analyze', { method: 'POST', body: form({ image: new Blob([img], { type: 'image/jpeg' }) }) });
const rIssue2 = await ok('/api/issues', {
  method: 'POST',
  body: form({
    draftId: rDraft2.draftId,
    lat: String(pt2.lat),
    lng: String(pt2.lng),
    address: '路线测试路后段',
    city: '北京市',
    district: '朝阳区',
    category: '缺少坡道或坡道损坏',
    title: '路口缺少无障碍坡道',
  }),
});

const routeBlind = await ok('/api/route/check', {
  method: 'POST',
  json: {
    from: { lat: 39.9300, lng: 116.4200 },
    to: { lat: 39.9390, lng: 116.4200 },
    profile: 'blind',
    bufferMeters: 55,
  },
});
assert.ok(routeBlind.obstacles.some((o: any) => o.id === rIssue1.id && o.priority === 'critical'), '视障模式下盲道被占应标为重点提醒');
assert.ok(routeBlind.obstacles.some((o: any) => o.id === rIssue2.id && o.priority === 'normal'), '视障模式下坡道破损仍应保留但非首要盲道提醒');
assert.ok(String(routeBlind.summary).includes('未整改路障'), '应返回沿途总结文案');
assert.ok(String(routeBlind.speechText).includes('顺路出行提醒'), '应返回语音播报文案');

const routeWheel = await ok('/api/route/check', {
  method: 'POST',
  json: {
    from: { lat: 39.9300, lng: 116.4200 },
    to: { lat: 39.9390, lng: 116.4200 },
    profile: 'wheelchair',
    bufferMeters: 55,
  },
});
assert.ok(routeWheel.obstacles.some((o: any) => o.id === rIssue2.id && o.priority === 'critical'), '轮椅模式下缺少坡道应标为重点提醒');

const routeTooFar = await rawCall('/api/route/check', {
  method: 'POST',
  json: { from: { lat: 39.9, lng: 116.4 }, to: { lat: 31.2, lng: 121.5 }, profile: 'all' },
});
assert.equal(routeTooFar.status, 400, '超 30 公里跨城路线应返回 400 提示');

// 清理新增测试点位
await ok(`/api/issues/${dupIssue.id}`, { method: 'DELETE' });
await ok(`/api/issues/${rIssue1.id}`, { method: 'DELETE' });
await ok(`/api/issues/${rIssue2.id}`, { method: 'DELETE' });

console.log('✅ 权限控制、防重复、AI 前后对比验真、出门前查顺路与游客分层权限全链路测试全部通过！');
