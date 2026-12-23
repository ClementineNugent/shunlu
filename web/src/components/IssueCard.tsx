import { AlertCircle, CheckCircle2, Clock, MapPin, Navigation, ShieldCheck, Users, Wrench } from 'lucide-react';
import { memo } from 'react';
import { Link } from 'react-router-dom';
import { assetUrl, isPassFresh, PASSABILITY_FRESH_MS, SEVERITY_TEXT, shouldShowPassPill, STATUS_COLOR, STATUS_TEXT, timeAgo, type Issue } from '../lib/api';
import { distanceMeters, formatDistance } from '../lib/geo';
import { useApp } from '../lib/store';
import CategoryIcon from './CategoryIcon';

export function StatusBadge({ status }: { status: Issue['status'] }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
      style={{ background: STATUS_COLOR[status] }}
    >
      {STATUS_TEXT[status]}
    </span>
  );
}

export function AiVerifiedBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full bg-emerald-50 font-semibold text-emerald-700 ring-1 ring-emerald-200/80 ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      }`}
    >
      <ShieldCheck className={compact ? 'h-3 w-3 shrink-0' : 'h-3.5 w-3.5 shrink-0'} />
      AI 核验已整改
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
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-semibold ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${
        isOk
          ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80'
          : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/80'
      }`}
    >
      {isOk ? <CheckCircle2 className="h-3 w-3 shrink-0" /> : <AlertCircle className="h-3 w-3 shrink-0" />}
      {timeAgo(passAt)}
      {passNearby ? '附近' : ''}确认：{isOk ? '现在可以走了' : '仍挡道'}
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
  return (
    <Link to={`/issue/${i.id}`} className="flex gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition active:scale-[0.99] active:bg-slate-50">
      <img
        src={assetUrl(i.photo)}
        alt={`${i.title}的现场照片`}
        width={92}
        height={92}
        className="h-[92px] w-[92px] shrink-0 rounded-xl bg-slate-100 object-cover"
        loading="lazy"
      />
      <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="shrink-0">
              <StatusBadge status={i.status} />
            </span>
            {i.aiVerifiedFixed && i.status === 'fixed' ? (
              <span className="shrink-0">
                <AiVerifiedBadge compact />
              </span>
            ) : reportCount > 1 ? (
              <span className="shrink-0 whitespace-nowrap rounded-full bg-brand-soft px-2 py-0.5 text-[10.5px] font-semibold text-brand">
                同处 {reportCount} 次
              </span>
            ) : (
              <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-slate-500">
                <CategoryIcon category={i.category} className="h-3 w-3 shrink-0 text-slate-400" />
                <span className="truncate">{i.category}</span>
              </span>
            )}
            <span className="ml-auto shrink-0 whitespace-nowrap text-[11px] text-slate-400">{timeAgo(i.createdAt)}</span>
          </div>
          <h3 className="mt-1.5 truncate text-[14.5px] font-semibold text-slate-900">{i.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-slate-500">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{i.address || `${i.lat.toFixed(5)}, ${i.lng.toFixed(5)}`}</span>
          </p>
        </div>
        {(showPassPill || overdueDays >= 1 || (i.status === 'processing' && i.handlerName)) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1">
            {showPassPill && (
              <PassabilityPill passStatus={i.passStatus} passAt={i.passAt} passNearby={i.passNearby} compact />
            )}
            {overdueDays >= 1 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                <Clock className="h-2.5 w-2.5 shrink-0" />
                已反映 {overdueDays} 天 · 待回看
              </span>
            )}
            {i.status === 'processing' && i.handlerName && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                <Wrench className="h-2.5 w-2.5 shrink-0" />
                {i.handlerRole ? `${i.handlerRole}处理中` : `${i.handlerName}处理中`}
              </span>
            )}
          </div>
        )}
        <div className="mt-1.5 flex items-center gap-1.5 overflow-hidden text-[11px] text-slate-500">
          <span className="shrink-0 whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">{SEVERITY_TEXT[i.severity]}</span>
          {dist && (
            <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-brand-soft/80 px-1.5 py-0.5 font-medium text-brand">
              <Navigation className="h-2.5 w-2.5 shrink-0" />
              {dist}
            </span>
          )}
          <span className="ml-auto inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-slate-500">
            <Users className="h-3 w-3 shrink-0 text-slate-400" />
            {i.confirmCount}人确认
          </span>
        </div>
      </div>
    </Link>
  );
}

const IssueCard = memo(IssueCardInner);
export default IssueCard;
