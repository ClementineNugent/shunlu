import { Capacitor } from '@capacitor/core';
import { BarChart3, Camera, ChevronDown, ChevronRight, Copy, FileText, Globe, ImageDown, Lightbulb, MapPin, Printer } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CategoryIcon from '../components/CategoryIcon';
import { StatusBadge } from '../components/IssueCard';
import CityPickerModal from '../components/report/CityPickerModal';
import HealthCard, { calcHealth, parseSummary, ratePercent, type ReportTotals } from '../components/report/HealthCard';
import SpeakButton from '../components/SpeakButton';
import { api, assetUrl, type Issue } from '../lib/api';
import { useApp } from '../lib/store';

const ReportPoster = lazy(() => import('../components/ReportPoster'));

type ReportData = {
  scope: string;
  total: ReportTotals;
  byCategory: { category: string; n: number }[];
  districtOptions: { district: string; n: number }[];
  byDistrict: { city: string; district: string; n: number; fixed: number }[];
  top: Issue[];
  summary: string;
  generatedAt: number;
};

export default function Report() {
  const { userGeo, refreshGeo, toast } = useApp();
  const isNative = Capacitor.isNativePlatform();
  const [params, setParams] = useSearchParams();
  const explicitAll = params.get('scope') === 'all';
  const paramCity = params.get('city') || '';
  const district = params.get('district') || '';

  const activeCity = explicitAll ? '' : paramCity || userGeo?.city || '';

  const [data, setData] = useState<ReportData | null>(null);
  const [dataCities, setDataCities] = useState<{ city: string; issues: number }[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ city: string; count: number }[]>('/api/issues/cities')
      .then(rows => setDataCities(rows.map(({ city, count }) => ({ city, issues: count }))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    setData(null);
    setPosterOpen(false);
    setError('');
    const q = new URLSearchParams();
    if (activeCity) q.set('city', activeCity);
    if (district) q.set('district', district);
    api<ReportData>(`/api/report?${q}`, { signal: ctrl.signal })
      .then(result => { if (!ctrl.signal.aborted) setData(result); })
      .catch((e) => !ctrl.signal.aborted && setError(e.message));
    return () => ctrl.abort();
  }, [activeCity, district]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onBack = (e: Event) => {
      e.preventDefault();
      setPickerOpen(false);
    };
    window.addEventListener('shunlu:back', onBack);
    return () => window.removeEventListener('shunlu:back', onBack);
  }, [pickerOpen]);

  function selectCity(nextCity: string) {
    setPickerOpen(false);
    if (!nextCity) setParams({ scope: 'all' });
    else setParams({ city: nextCity });
  }

  const max = Math.max(1, ...(data?.byCategory.map((c) => c.n) || [1]));
  const health = data && data.total.n > 0 ? calcHealth(data.total) : null;
  const parsed = useMemo(() => (data?.summary ? parseSummary(data.summary) : { overview: '', suggestions: [] }), [data?.summary]);
  const titleText = `${data?.scope || activeCity + district || '全国'}无障碍体检报告`;
  // 明确保存生成报告时的范围，接收方的定位不应改变分享内容。
  const shareParams = new URLSearchParams();
  if (activeCity) shareParams.set('city', activeCity);
  else shareParams.set('scope', 'all');
  if (district) shareParams.set('district', district);
  const reportUrl = `${location.origin}/report?${shareParams}`;

  async function copyReportLink() {
    const url = reportUrl;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      ta.remove();
      if (!copied) {
        toast('复制失败，请使用分享长图中的二维码');
        return;
      }
    }
    toast('已复制报告链接，粘贴到电脑或系统浏览器即可打印 PDF');
  }

  return (
    <div className="min-h-full bg-surface pb-12">
      <header className="no-print safe-top sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200/70 bg-white/95 px-4 pb-2.5 backdrop-blur-md [--st-pad:0.625rem]">
        <button
          onClick={() => setPickerOpen(true)}
          className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-[14px] font-semibold text-slate-800 transition active:scale-95 active:bg-slate-100"
        >
          {activeCity ? <MapPin className="h-4 w-4 shrink-0 text-brand" /> : <Globe className="h-4 w-4 shrink-0 text-brand" />}
          <span className="truncate">{activeCity || '全国汇总'}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        {(activeCity || district) && (
          <button
            onClick={() => selectCity('')}
            className="shrink-0 rounded-full px-2.5 py-1.5 text-[12px] font-medium text-slate-500 transition active:bg-slate-100"
          >
            看全国
          </button>
        )}

        {data && data.total.n > 0 && (
          <button
            onClick={() => setPosterOpen(true)}
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-3.5 py-1.5 text-[13px] font-semibold text-white shadow-xs transition active:scale-95 active:bg-brand-dark"
          >
            <ImageDown className="h-3.5 w-3.5" />
            分享长图
          </button>
        )}
      </header>

      <div className="bg-gradient-to-br from-brand to-brand-dark px-5 pb-14 pt-6 text-white">
        <p className="text-[12px] font-medium text-white/75">无障碍环境城市体检</p>
        <h1 className="mt-1 text-[20px] font-bold leading-snug tracking-tight sm:text-[23px] [text-wrap:balance]">{titleText}</h1>
        <p className="mt-1 text-[12px] text-white/70">更新于 {data ? new Date(data.generatedAt).toLocaleString('zh-CN') : '…'}</p>

        {activeCity && data && data.districtOptions.length > 0 && (
          <div className="no-print no-scrollbar mt-4 flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              onClick={() => setParams({ city: activeCity })}
              className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition active:scale-95 ${!district ? 'bg-white text-brand shadow-xs' : 'bg-white/15 text-white'}`}
            >
              全市
            </button>
            {data.districtOptions.map((d) => (
              <button
                key={d.district}
                onClick={() => setParams({ city: activeCity, district: d.district })}
                className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition active:scale-95 ${district === d.district ? 'bg-white text-brand shadow-xs' : 'bg-white/15 text-white'}`}
              >
                {d.district} ({d.n})
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="p-6 text-[14px] text-red-600">{error}</p>}
      {!data && !error && <p className="p-12 text-center text-[14px] text-slate-400">正在汇总体检数据…</p>}

      {data && data.total.n === 0 && (
        <div className="-mt-8 mx-4 rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
            <MapPin className="h-7 w-7" />
          </div>
          <p className="mt-4 text-[16px] font-semibold text-slate-900">{activeCity ? `${activeCity}${district}暂时还没有记录` : '暂时还没有记录'}</p>
          <p className="mt-1 text-[13px] text-slate-500">拍下身边的第一处无障碍问题，即可点亮本城体检报告</p>
          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
            <Link to="/capture" className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white">
              <Camera className="h-4 w-4" />
              去拍下第一条
            </Link>
            {activeCity && (
              <button
                onClick={() => selectCity('')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-5 py-2.5 text-[14px] font-medium text-slate-700"
              >
                <Globe className="h-4 w-4" />
                查看全国汇总
              </button>
            )}
          </div>
        </div>
      )}

      {data && data.total.n > 0 && health && (
        <div className="-mt-9 space-y-3.5 px-4">
          <HealthCard total={data.total} />

          <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-slate-900">
                <FileText className="h-4 w-4 text-brand" />
                现状摘要
              </h2>
              <SpeakButton
                label="听报告"
                text={`${titleText}。当前无障碍健康度 ${health.score} 分，评级 ${health.grade}，共记录 ${data.total.n} 处问题，已整改 ${data.total.fixed || 0} 处。${data.summary}`}
              />
            </div>
            <p className="rounded-xl bg-brand-soft/65 p-3.5 text-[14px] leading-relaxed text-slate-700">{parsed.overview || data.summary}</p>
          </section>

          {parsed.suggestions.length > 0 && (
            <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
              <h2 className="mb-3 flex items-center gap-1.5 text-[15px] font-semibold text-slate-900">
                <Lightbulb className="h-4 w-4 text-amber-500" />
                优先整改建议
              </h2>
              <ol className="space-y-2.5">
                {parsed.suggestions.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-3 rounded-xl bg-slate-50/90 p-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-brand-soft text-[12px] font-bold text-brand">
                      0{idx + 1}
                    </span>
                    <p className="text-[13.5px] leading-relaxed text-slate-700">{item}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
            <h2 className="mb-3 flex items-center gap-1.5 text-[15px] font-semibold text-slate-900">
              <BarChart3 className="h-4 w-4 text-brand" />
              问题类型分布
            </h2>
            <ul className="space-y-2.5">
              {data.byCategory.map((c) => (
                <li key={c.category} className="flex items-center gap-2.5 text-[13px]">
                  <span className="flex w-32 shrink-0 items-center gap-1.5 truncate text-slate-700">
                    <CategoryIcon category={c.category} className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{c.category}</span>
                  </span>
                  <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-brand transition-all duration-500" style={{ width: `${(c.n / max) * 100}%` }} />
                  </span>
                  <span className="w-7 text-right font-semibold text-slate-800">{c.n}</span>
                </li>
              ))}
            </ul>
          </section>

          {data.byDistrict.length > 0 && (
            <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
              <h2 className="mb-2.5 text-[15px] font-semibold text-slate-900">各区县情况</h2>
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-slate-400">
                    <th className="py-2 font-medium">区县</th>
                    <th className="py-2 font-medium">问题数</th>
                    <th className="py-2 font-medium">已整改</th>
                    <th className="py-2 text-right font-medium">整改率</th>
                  </tr>
                </thead>
                <tbody>
                  {data.byDistrict.map((d) => (
                    <tr key={JSON.stringify([d.city, d.district])} className="border-b border-slate-50 last:border-0">
                      <td className="py-2.5">
                        {d.city ? (
                          <button className="font-medium text-brand" onClick={() => setParams({ city: d.city, district: d.district })}>
                            {activeCity ? d.district : `${d.city} · ${d.district}`}
                          </button>
                        ) : `城市未知 · ${d.district}`}
                      </td>
                      <td>{d.n}</td>
                      <td>{d.fixed}</td>
                      <td className="text-right font-medium">{ratePercent(d.fixed, d.n)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-xs">
            <h2 className="mb-3 text-[15px] font-semibold text-slate-900">市民最关注的问题</h2>
            <ol className="space-y-2.5">
              {data.top.map((i) => (
                <li key={i.id}>
                  <Link to={`/issue/${i.id}`} className="flex items-center gap-3 rounded-xl bg-slate-50 p-2.5 transition active:scale-[0.99] active:bg-slate-100">
                    <img src={assetUrl(i.photo)} alt={i.title} width={56} height={56} className="h-14 w-14 shrink-0 rounded-lg bg-slate-200 object-cover" loading="lazy" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <StatusBadge status={i.status} />
                        <b className="truncate text-[14px] text-slate-900">{i.title}</b>
                      </span>
                      <span className="mt-1 block truncate text-[12px] text-slate-500">{i.address}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-400">{i.confirmCount} 人确认遇到</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </Link>
                </li>
              ))}
            </ol>
          </section>

          <div className="no-print grid grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={() => setPosterOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand py-3 text-[14px] font-semibold text-white shadow-xs transition active:scale-[0.98]"
            >
              <ImageDown className="h-4 w-4" />
              保存长图分享
            </button>
            {isNative ? (
              <button
                onClick={copyReportLink}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-3 text-[14px] font-semibold text-slate-700 transition active:scale-[0.98]"
              >
                <Copy className="h-4 w-4" />
                复制链接打 PDF
              </button>
            ) : (
              <button
                onClick={() => window.print()}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-3 text-[14px] font-semibold text-slate-700 transition active:scale-[0.98]"
              >
                <Printer className="h-4 w-4" />
                导出 PDF
              </button>
            )}
          </div>

          <p className="px-1 text-center text-[11px] leading-relaxed text-slate-400">
            本报告基于市民通过「顺路」自愿提交的随手拍数据汇总生成，仅供参考。
          </p>
        </div>
      )}

      {pickerOpen && (
        <CityPickerModal
          activeCity={activeCity}
          userCity={userGeo?.city}
          dataCities={dataCities}
          onLocateCity={async () => (await refreshGeo(false))?.city || null}
          onSelect={selectCity}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {posterOpen && data && health && (
        <Suspense fallback={null}>
          <ReportPoster
            title={titleText}
            reportUrl={reportUrl}
            score={health.score}
            grade={health.grade}
            gradeColor={health.color}
            total={data.total}
            byCategory={data.byCategory}
            overview={parsed.overview || data.summary}
            suggestions={parsed.suggestions}
            onClose={() => setPosterOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
