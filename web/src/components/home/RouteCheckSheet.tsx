import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, Route, X } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { assetUrl, isTrustedPassableForSafety, PASSABILITY_ROUTE_MS } from '../../lib/api';
import {
  formatMetersZh,
  MOBILITY_PROFILES,
  type MobilityProfile,
  type RouteCheckResult,
  type RouteObstacle,
  type RoutePoint,
} from '../../lib/route';
import CategoryIcon from '../CategoryIcon';
import { PassabilityPill, StatusBadge } from '../IssueCard';
import SpeakButton from '../SpeakButton';

type Props = {
  origin: RoutePoint;
  destination: RoutePoint;
  report: RouteCheckResult;
  profile: MobilityProfile;
  onProfileChange: (p: MobilityProfile) => void;
  onFocusObstacle?: (o: RouteObstacle) => void;
  onEditRoute: () => void;
  onClose: () => void;
  inline?: boolean;
};

function numberClass(obs: RouteObstacle) {
  const color = obs.priority === 'critical' ? 'bg-red-600 ring-red-200' : 'bg-amber-500 ring-amber-100';
  return `grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white ring-2 ${color}`;
}

function shortEndpoint(label: string) {
  const noProv = label.replace(/^(中国)?[^市区县]{1,6}省/, '');
  const noCity = noProv.replace(/^[^市区县]{2,6}市(?=.{3,})/, '');
  const noDist = noCity.replace(/^[^市区县]{1,5}[区县](?=.{3,})/, '');
  return noDist || noCity || noProv || label;
}

export default function RouteCheckSheet({
  origin,
  destination,
  report,
  profile,
  onProfileChange,
  onFocusObstacle,
  onEditRoute,
  onClose,
  inline = false,
}: Props) {
  // 默认仅在 <= 2 处路障时展开清单，避免底卡过高遮住地图路线
  const [expanded, setExpanded] = useState(inline || (report.totalCount > 0 && report.totalCount <= 2));
  const rawCount = report.rawReportCount ?? report.totalCount;
  const mergedDupCount = Math.max(0, rawCount - report.totalCount);

  const tone =
    report.rating === 'smooth'
      ? { box: 'bg-emerald-50/90 border-emerald-200/80 text-emerald-900', icon: CheckCircle2, iconCls: 'text-emerald-600' }
      : report.rating === 'warning'
        ? { box: 'bg-red-50/90 border-red-200/80 text-red-950', icon: AlertTriangle, iconCls: 'text-red-500' }
        : { box: 'bg-amber-50/90 border-amber-200/80 text-amber-950', icon: AlertTriangle, iconCls: 'text-amber-600' };
  const StatusIcon = tone.icon;

  return (
    <section
      className={
        inline
          ? 'overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm'
          : 'sheet-up absolute inset-x-3.5 bottom-8 z-20 overflow-hidden rounded-[22px] bg-white shadow-[0_14px_38px_rgba(15,23,42,0.18)] ring-1 ring-slate-900/6'
      }
      aria-label="沿途无障碍路况总结"
    >
      {/* 顶部拖拽感握条（点击可快速折叠/展开清单） */}
      {!inline && report.obstacles.length > 0 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full justify-center pb-0.5 pt-2"
          aria-label={expanded ? '收起沿途路障清单' : '展开沿途路障清单'}
        >
          <span className="h-1 w-9 rounded-full bg-slate-200" />
        </button>
      )}

      {/* 顶栏：起终点双侧独立截断（始终同时看见起点和终点）+ 距离/时长 + 换路线/关闭 */}
      <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
          <Route className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1 text-[13px] font-semibold text-slate-900">
            <span className="max-w-[44%] truncate">{shortEndpoint(origin.label)}</span>
            <span className="shrink-0 text-slate-400">→</span>
            <span className="min-w-0 flex-1 truncate">{shortEndpoint(destination.label)}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {report.estimated ? '直线估算' : '步行约'} {formatMetersZh(report.distanceMeters)} · 约 {report.durationMinutes} 分钟
          </p>
        </div>
        <button
          type="button"
          onClick={onEditRoute}
          className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-[11.5px] font-medium text-slate-600 transition active:bg-slate-200"
        >
          换路线
        </button>
        <button
          type="button"
          onClick={onClose}
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-500 transition active:bg-slate-200"
          aria-label="退出路线排查"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 出行需求切换（零延迟重算重点路障高亮与播报文案） */}
      <div className="flex items-center gap-1 border-b border-slate-100 px-3 py-2" role="radiogroup" aria-label="按出行需求区分提醒">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
          {MOBILITY_PROFILES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={profile === item.id}
              onClick={() => onProfileChange(item.id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
                profile === item.id ? 'bg-brand text-white shadow-2xs' : 'bg-slate-100 text-slate-600 active:bg-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="shrink-0">
          <SpeakButton text={report.speechText} label="播报" className="!px-2.5 !py-1 !text-[11.5px]" />
        </div>
      </div>

      {/* 一句话核心总结 */}
      <div className="px-3.5 py-2.5">
        <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[12.5px] leading-relaxed ${tone.box}`}>
          <StatusIcon className={`mt-0.5 h-4 w-4 shrink-0 ${tone.iconCls}`} />
          <p role="status" className="font-medium">{report.summary}</p>
        </div>

        {/* 沿途路障明细开关与去重后列表 */}
        {report.obstacles.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="flex w-full items-center justify-between py-1 text-[12px] font-semibold text-slate-600"
            >
              <span className="truncate">
                沿途 {report.totalCount} 处提醒
                {mergedDupCount > 0 ? `（已合并 ${mergedDupCount} 条重复上报）` : report.criticalCount > 0 ? `（${report.criticalCount} 处重点提醒）` : ''}
              </span>
              {expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />}
            </button>

            {expanded && (
              <ul className="mt-1 max-h-[24vh] divide-y divide-slate-100 overflow-y-auto pr-0.5">
                {report.obstacles.map((obs, idx) => (
                  <li key={obs.id} className="flex items-center gap-2.5 py-2">
                    {onFocusObstacle ? (
                      <button
                        type="button"
                        onClick={() => onFocusObstacle(obs)}
                        className={numberClass(obs)}
                        aria-label={`在地图上定位第 ${idx + 1} 处路障：${obs.title}`}
                      >
                        {idx + 1}
                      </button>
                    ) : (
                      <span className={numberClass(obs)} aria-hidden>{idx + 1}</span>
                    )}
                    <Link to={`/issue/${obs.id}`} className="flex min-w-0 flex-1 items-center gap-2.5 active:opacity-80">
                      <img
                        src={assetUrl(obs.photo)}
                        alt={obs.title}
                        width={44}
                        height={44}
                        className="h-11 w-11 shrink-0 rounded-lg bg-slate-100 object-cover"
                        loading="lazy"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                            {formatMetersZh(obs.alongMeters)}处
                          </span>
                          {(obs.reportCount || 1) > 1 && (
                            <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-brand">
                              同处 {obs.reportCount} 次上报
                            </span>
                          )}
                          {obs.priority === 'critical' && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-red-700">重点提醒</span>
                          )}
                          {obs.status === 'fixed' ? (
                            <span className="text-[11px] font-semibold text-rose-700">整改后再次受阻</span>
                          ) : <StatusBadge status={obs.status} />}
                          <PassabilityPill
                            passStatus={
                              obs.passStatus === 'passable' && !isTrustedPassableForSafety(obs, PASSABILITY_ROUTE_MS)
                                ? ''
                                : obs.passStatus
                            }
                            passAt={obs.passAt}
                            passNearby={obs.passNearby}
                            windowMs={PASSABILITY_ROUTE_MS}
                            compact
                          />
                        </div>
                        <p className="mt-0.5 truncate text-[13px] font-semibold text-slate-900">{obs.title}</p>
                        <p className="flex items-center gap-1 truncate text-[11px] text-slate-500">
                          <CategoryIcon category={obs.category} className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate">{obs.focusReason}</span>
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
