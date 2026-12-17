import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TtlLruCache } from './lib/cache.js';
import { decideRecheckOutcome } from './lib/recheck.js';
import {
  analyzeRouteAccessibility,
  boundingBox,
  decodeTencentPolyline,
  distanceMeters,
  gcj02ToWgs84,
  projectPointToRoute,
  wgs84ToGcj02,
  type RouteCandidateIssue,
  type WalkingRoute,
} from './lib/spatial.js';

describe('TtlLruCache', () => {
  it('evicts least recently used entry when full and refreshes recency on get', () => {
    const cache = new TtlLruCache<string, number>(2, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    assert.equal(cache.get('a'), 1); // refreshes a, b becomes LRU
    cache.set('c', 3);
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a'), 1);
    assert.equal(cache.get('c'), 3);
  });

  it('expires entries after TTL', () => {
    const cache = new TtlLruCache<string, string>(4, 1);
    cache.set('k', 'v', -1);
    assert.equal(cache.get('k'), undefined);
  });
});

describe('spatial module', () => {
  it('converts GCJ-02 <-> WGS84 within 1 meter accuracy', () => {
    const orig = { lat: 43.8256, lng: 125.2764 };
    const wgs = gcj02ToWgs84(orig.lat, orig.lng);
    const back = wgs84ToGcj02(wgs.lat, wgs.lng);
    assert.ok(distanceMeters(orig, back) < 1, '往返坐标转换误差应小于 1 米');
  });

  it('decodes Tencent compressed delta polyline accurately', () => {
    const pts = decodeTencentPolyline([39.9087, 116.3975, 1000, 2000, 500, -1000]);
    assert.equal(pts.length, 3);
    assert.ok(Math.abs(pts[0].lat - 39.9087) < 1e-6);
    assert.ok(Math.abs(pts[1].lat - 39.9097) < 1e-6);
    assert.ok(Math.abs(pts[1].lng - 116.3995) < 1e-6);
    assert.ok(Math.abs(pts[2].lat - 39.9102) < 1e-6);
    assert.ok(Math.abs(pts[2].lng - 116.3985) < 1e-6);
  });

  it('projects point onto walking route and measures along/offset distances', () => {
    // 沿正北直线约 1000 米（1 度纬度 ≈ 111.32km，0.009 度 ≈ 1002 米）
    const polyline = [
      { lat: 39.9, lng: 116.4 },
      { lat: 39.9045, lng: 116.4 },
      { lat: 39.909, lng: 116.4 },
    ];
    // 在约 334 米处，偏东约 20 米
    const pt = { lat: 39.903, lng: 116.40023 };
    const proj = projectPointToRoute(pt, polyline);
    assert.ok(proj.alongMeters > 310 && proj.alongMeters < 360, `alongMeters=${proj.alongMeters}`);
    assert.ok(proj.offsetMeters > 12 && proj.offsetMeters < 28, `offsetMeters=${proj.offsetMeters}`);
  });

  it('analyzes route accessibility by mobility profile and generates concise Chinese summary + speech', () => {
    const route: WalkingRoute = {
      distanceMeters: 1100,
      durationMinutes: 15,
      source: 'tencent',
      estimated: false,
      polyline: [
        { lat: 39.9, lng: 116.4 },
        { lat: 39.905, lng: 116.4 },
        { lat: 39.91, lng: 116.4 },
      ],
    };

    const mk = (partial: Partial<RouteCandidateIssue> & { id: string; lat: number; lng: number; category: string; title: string }): RouteCandidateIssue => ({
      address: '测试路段',
      city: '北京市',
      district: '东城区',
      severity: 2,
      description: '测试描述',
      photo: '/uploads/issues/x.jpg',
      status: 'pending',
      confirmCount: 1,
      createdAt: Date.now(),
      ...partial,
    });

    const candidates: RouteCandidateIssue[] = [
      mk({ id: 'blind-1', lat: 39.9029, lng: 116.4001, category: '盲道被占用', title: '盲道被单车占压' }),
      mk({ id: 'ramp-2', lat: 39.907, lng: 116.40005, category: '缺少坡道或坡道损坏', title: '路口缘石坡道破损' }),
      mk({ id: 'fixed-3', lat: 39.904, lng: 116.4, category: '盲道被占用', title: '已修好路障', status: 'fixed' }),
      mk({ id: 'far-4', lat: 39.905, lng: 116.404, category: '坡道过陡', title: '300米外不顺路路障' }),
    ];

    const blindReport = analyzeRouteAccessibility(route, candidates, 'blind', 50);
    assert.equal(blindReport.totalCount, 2, '应排除已整改与远离路线的点位');
    assert.equal(blindReport.obstacles[0].id, 'blind-1', '应按行走先后顺序排列');
    assert.equal(blindReport.obstacles[0].priority, 'critical', '视障模式应重点高亮盲道被占用');
    assert.equal(blindReport.obstacles[1].priority, 'normal');
    assert.equal(blindReport.criticalCount, 1);
    assert.ok(blindReport.summary.includes('1.1 公里'));
    assert.ok(blindReport.summary.includes('2 处未整改路障'));
    assert.ok(blindReport.summary.includes('盲道被单车占压'));
    assert.ok(blindReport.summary.includes('建议提前绕行'));
    assert.ok(blindReport.speechText.includes('顺路出行提醒'));

    const wheelReport = analyzeRouteAccessibility(route, candidates, 'wheelchair', 50);
    assert.equal(wheelReport.obstacles[0].priority, 'normal');
    assert.equal(wheelReport.obstacles[1].priority, 'critical', '轮椅模式应重点高亮缺少坡道/坡道损坏');
    assert.ok(wheelReport.summary.includes('路口缘石坡道破损'));

    const smoothReport = analyzeRouteAccessibility(route, [], 'all', 50);
    assert.equal(smoothReport.rating, 'smooth');
    assert.equal(smoothReport.totalCount, 0);
    assert.ok(smoothReport.summary.includes('暂未发现未整改路障'));

    const box = boundingBox(39.9, 116.4, 50);
    assert.ok(box.maxLat > 39.9 && box.minLat < 39.9);
  });

  it('merges duplicate reports at the same spot into one route obstacle with reportCount', () => {
    const route: WalkingRoute = {
      distanceMeters: 600,
      durationMinutes: 8,
      source: 'tencent',
      estimated: false,
      polyline: [
        { lat: 39.9, lng: 116.4 },
        { lat: 39.9054, lng: 116.4 },
      ],
    };
    const mk = (id: string, lat: number, lng: number, severity: number, title: string): RouteCandidateIssue => ({
      id,
      lat,
      lng,
      address: '同一校门口',
      city: '北京市',
      district: '东城区',
      category: '盲道被占用',
      severity,
      title,
      description: '测试描述',
      photo: '/uploads/issues/x.jpg',
      status: 'pending',
      confirmCount: 1,
      createdAt: Date.now(),
    });
    // 同一位置 20 米内有 3 条重复提交，远处 300 米还有 1 条独立路障
    const candidates: RouteCandidateIssue[] = [
      mk('dup-1', 39.901, 116.4, 2, '单车占盲道-轻'),
      mk('dup-2', 39.90112, 116.40005, 3, '私家车完全堵死盲道'),
      mk('dup-3', 39.90105, 116.39996, 1, '单车占盲道-旧'),
      mk('far-ok', 39.904, 116.4, 2, '另一处盲道占用'),
    ];
    const report = analyzeRouteAccessibility(route, candidates, 'all', 50);
    assert.equal(report.rawReportCount, 4, '原始沿途记录应为 4 条');
    assert.equal(report.totalCount, 2, '同位置重复提交应合并为 1 处，共 2 处不同点位');
    assert.equal(report.obstacles[0].id, 'dup-2', '应保留隐患等级最高的记录作为代表');
    assert.equal(report.obstacles[0].reportCount, 3, '同位置合并次数应为 3');
    assert.equal(report.obstacles[1].reportCount, 1);
  });
});

describe('recheck AI verification policy', () => {
  it('rejects non-street photo, different scene, and not_fixed verdict', () => {
    const badPhoto = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: false,
      priorFormalClaims: 0,
      aiCompare: { accept: false, reason: '请勿上传自拍', sameScene: false, verdict: 'not_fixed', confidence: 95, summary: '', privacyBoxes: [] },
    });
    assert.equal(badPhoto.accepted, false);

    const diffScene = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: false,
      priorFormalClaims: 0,
      aiCompare: { accept: true, reason: '', sameScene: false, verdict: 'uncertain', confidence: 88, summary: '拍摄的是室内桌面', privacyBoxes: [] },
    });
    assert.equal(diffScene.accepted, false);

    const stillBlocked = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: true,
      priorFormalClaims: 2,
      aiCompare: { accept: true, reason: '', sameScene: true, verdict: 'not_fixed', confidence: 86, summary: '共享单车仍占压盲道', privacyBoxes: [] },
    });
    assert.equal(stillBlocked.accepted, false);
    assert.ok(stillBlocked.error.includes('尚未清理'));
  });

  it('stamps AI verified fixed when formal user uploads AI-confirmed cleared photo', () => {
    const res = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: false,
      priorFormalClaims: 0,
      aiCompare: { accept: true, reason: '', sameScene: true, verdict: 'fixed', confidence: 91, summary: '盲道单车已清空', privacyBoxes: [] },
    });
    assert.equal(res.accepted, true);
    assert.equal(res.nextStatus, 'fixed');
    assert.equal(res.markAiVerified, true);
    assert.equal(res.aiVerifyNote, '盲道单车已清空');
  });

  it('prevents guest from auto-closing even when AI confirms cleared', () => {
    const res = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: true,
      isOwnerOrAdmin: false,
      priorFormalClaims: 0,
      aiCompare: { accept: true, reason: '', sameScene: true, verdict: 'fixed', confidence: 95, summary: '盲道已清理', privacyBoxes: [] },
    });
    assert.equal(res.accepted, true);
    assert.equal(res.storedType, 'fixed_claim');
    assert.equal(res.nextStatus, 'pending');
    assert.equal(res.markAiVerified, false);
  });

  it('falls back to 2-citizen consensus when AI comparison is uncertain', () => {
    const first = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: false,
      priorFormalClaims: 0,
      aiCompare: { accept: true, reason: '', sameScene: true, verdict: 'uncertain', confidence: 50, summary: '画面相似', privacyBoxes: [] },
    });
    assert.equal(first.accepted, true);
    assert.equal(first.storedType, 'fixed_claim');
    assert.equal(first.nextStatus, 'pending');

    const second = decideRecheckOutcome({
      type: 'fixed',
      currentStatus: 'pending',
      isGuest: false,
      isOwnerOrAdmin: false,
      priorFormalClaims: 1,
      aiCompare: { accept: true, reason: '', sameScene: true, verdict: 'uncertain', confidence: 50, summary: '画面相似', privacyBoxes: [] },
    });
    assert.equal(second.accepted, true);
    assert.equal(second.storedType, 'fixed');
    assert.equal(second.nextStatus, 'fixed');
    assert.equal(second.markAiVerified, false);
  });
});
