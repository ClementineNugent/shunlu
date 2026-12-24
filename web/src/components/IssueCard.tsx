import { AlertCircle, CheckCircle2, MapPin, ShieldCheck, Users } from 'lucide-react';
import { memo } from 'react';
import { Link } from 'react-router-dom';
import { assetUrl, isPassFresh, PASSABILITY_FRESH_MS, SEVERITY_TEXT, shouldShowPassPill, STATUS_COLOR, STATUS_TEXT, timeAgo, type Issue } from '../lib/api';
import { distanceMeters, formatDistance } from '../lib/geo';
import { useApp } from '../lib/store';
import CategoryIcon from './CategoryIcon';

export function StatusBadge({ status }: { status: Issue['status'] }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold leading-tight text-white"
      style={{ background: STATUS_COLOR[status] }}
    >
      {STATUS_TEXT[status]}
    </span>
  );
}

export function AiVerifiedBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 font-semibold leading-tight text-emerald-800 ${
        compact ? 'px-2 py-0.5 text-[12px]' : 'px-2.5 py-0.5 text-[12px]'
      }`}
    >
      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
      AI 验真
    </span>
  );
}

export function PassabilityPill({
  passStatus,
  passAt,
  passNearby,
  compact = false,
  windowMs = PASSABILITY_FRESH_MS,
}: {
  passStatus?: Issue['passStatus'];
  passAt?: number | null;
  passNearby?: boolean;
  compact?: boolean;
  windowMs?: number;
}) {
  if (!passStatus || !passAt || !isPassFresh(passAt, windowMs)) return null;
  const isOk = passStatus === 'passable';
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border font-semibold leading-tight text-[12px] ${
        compact ? 'px-2 py-0.5' : 'px-2.5 py-0.5'
      } ${
        isOk
          ? 'border-teal-200 bg-teal-50 text-teal-800'
          : 'border-rose-200 bg-rose-50 text-rose-800'
      }`}
    >
      {isOk ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> : <AlertCircle className="h-3.5 w-3.5 shrink-0" />}
      {compact
        ? isOk
          ? '可通行'
          : '仍挡道'
        : `${timeAgo(passAt)}${passNearby ? '附近' : ''}确认：${isOk ? '现在可以走了' : '仍挡道'}`}
    </span>
  );
}

function IssueCardInner({ issue: i, reportCount = 1 }: { issue: Issue; reportCount?: number }) {
  const { userGeo } = useApp();
  const dist = userGeo ? formatDistance(distanceMeters(userGeo, { lat: i.lat, lng: i.lng })) : '';
  const showPassPill = shouldShowPassPill(i);
  const overdueDays =
    i.status === 'reported' && !showPassPill && i.reportedAt
      ? Math.floor((Date.now() - i.reportedAt) / 86400_000)
      : -1;

  const metaParts: string[] = [i.category, SEVERITY_TEXT[i.severity]];
  if (reportCount > 1) metaParts.push(`同处 ${reportCount} 次`);
  if (overdueDays >= 1) metaParts.push(`已反映 ${overdueDays} 天`);
  else if (i.status === 'processing' && i.handlerName) {
    metaParts.push(i.handlerRole ? `${i.handlerRole}处理中` : `${i.handlerName}处理中`);
  }
  if (dist) metaParts.push(dist);

  return (
    <Link
      to={`/issue/${i.id}`}
      className="flex gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 transition hover:border-slate-300 active:scale-[0.99] active:bg-slate-50"
    >
      <img
        src={assetUrl(i.photo)}
        alt={`${i.title}的现场照片`}
        width={88}
        height={88}
        className="h-[88px] w-[88px] shrink-0 rounded-xl bg-slate-100 object-cover"
        loading="lazy"
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div>
          {/* 顶行严格限制最多 2 枚状态胶囊，保持清晰扫视节奏 */}
          <div className="flex items-center gap-1.5">
            <StatusBadge status={i.status} />
            {showPassPill ? (
              <PassabilityPill passStatus={i.passStatus} passAt={i.passAt} passNearby={i.passNearby} compact />
            ) : i.aiVerifiedFixed && i.status === 'fixed' ? (
              <AiVerifiedBadge compact />
            ) : null}
            <span className="ml-auto shrink-0 whitespace-nowrap text-[12px] tabular-nums text-slate-600">{timeAgo(i.createdAt)}</span>
          </div>

          <h3 className="mt-1.5 line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{i.title}</h3>

          <p className="mt-1 flex items-center gap-1 truncate text-[12.5px] text-slate-600">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="truncate">{i.address || `${i.lat.toFixed(5)}, ${i.lng.toFixed(5)}`}</span>
          </p>
        </div>

        {/* 底部统一文字元数据行：始终保留分类，绝不被合并数或验真标签挤掉 */}
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[12px] tabular-nums text-slate-600">
          <span className="inline-flex min-w-0 items-center gap-1 truncate">
            <CategoryIcon category={i.category} className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span className="truncate">{metaParts.join(' · ')}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-slate-700">
            <Users className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            {i.confirmCount}
          </span>
        </div>
      </div>
    </Link>
  );
}

const IssueCard = memo(IssueCardInner);
export default IssueCard;
