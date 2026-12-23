import { AlertCircle, ChevronLeft, Loader2, MapPin } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { appHomePath } from '../App';
import CameraViewfinder from '../components/capture/CameraViewfinder';
import { DemoDoneView, SubmitDoneView } from '../components/capture/CaptureResultView';
import DuplicateAlertSheet from '../components/capture/DuplicateAlertSheet';
import IssueConfirmForm, { type CaptureAnalysis } from '../components/capture/IssueConfirmForm';
import type { MosaicHandle } from '../components/MosaicEditor';
import { api, fetchAuthedBlobUrl, type NearbyIssue } from '../lib/api';
import { DEFAULT_CENTER, locate } from '../lib/geo';
import { compressImage, readPhotoGps } from '../lib/image';
import { useApp } from '../lib/store';

type Step = 'pick' | 'analyzing' | 'rejected' | 'confirm' | 'submitting' | 'done' | 'demoDone';
type Pos = { lat: number; lng: number };

export default function Capture() {
  const { config, isGuest, ensureSession, openAuth, userGeo, refreshGeo, toast } = useApp();
  const nav = useNavigate();
  const [step, setStep] = useState<Step>('pick');
  const [preview, setPreview] = useState('');
  const [reason, setReason] = useState('');
  const [draft, setDraft] = useState<{ id: string; photo: string; blurredCount: number; isDemo: boolean } | null>(null);
  const [form, setForm] = useState<CaptureAnalysis | null>(null);
  const [demoReport, setDemoReport] = useState<{ reportText: string; channel: string; department: string } | null>(null);
  const [demoPhoto, setDemoPhoto] = useState('');
  const [pos, setPos] = useState<Pos | null>(() => (userGeo ? { lat: userGeo.lat, lng: userGeo.lng } : null));
  const [livePos, setLivePos] = useState<Pos | null>(() => (userGeo ? { lat: userGeo.lat, lng: userGeo.lng } : null));
  const [posSource, setPosSourceState] = useState<'live' | 'exif' | 'album_no_exif'>('live');
  const posSourceRef = useRef<'live' | 'exif' | 'album_no_exif'>('live');
  const setPosSource = (s: 'live' | 'exif' | 'album_no_exif') => {
    posSourceRef.current = s;
    setPosSourceState(s);
  };
  const [locError, setLocError] = useState('');
  const [geo, setGeo] = useState({ address: userGeo?.address || '', city: userGeo?.city || '', district: userGeo?.district || '' });
  const [doneId, setDoneId] = useState('');
  const [doneChannel, setDoneChannel] = useState('12345');

  // 50 米内同位置防重复检测状态
  const [nearbyIssues, setNearbyIssues] = useState<NearbyIssue[]>([]);
  const [dupModalOpen, setDupModalOpen] = useState(false);
  const [dupDismissed, setDupDismissed] = useState(false);
  const [confirmingDupId, setConfirmingDupId] = useState<string | null>(null);
  const promptedDraftKeyRef = useRef('');

  const mosaic = useRef<MosaicHandle>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const albumInput = useRef<HTMLInputElement>(null);
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  function trackBlobUrl(url: string) {
    if (url.startsWith('blob:')) blobUrlsRef.current.add(url);
    return url;
  }

  function revokeBlobUrl(url?: string | null) {
    if (url && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
      blobUrlsRef.current.delete(url);
    }
  }

  useEffect(() => {
    const urls = blobUrlsRef.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const u of urls) URL.revokeObjectURL(u);
      urls.clear();
    };
  }, []);

  useEffect(() => {
    if (!dupModalOpen) return;
    const onBack = (e: Event) => {
      if (e.defaultPrevented) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setDupModalOpen(false);
    };
    window.addEventListener('shunlu:back', onBack, { capture: true });
    return () => window.removeEventListener('shunlu:back', onBack, { capture: true });
  }, [dupModalOpen]);

  useEffect(() => {
    locate()
      .then((p) => {
        setLivePos(p);
        setPos((prev) => (prev && posSourceRef.current === 'exif' ? prev : p));
      })
      .catch((e) => {
        setLocError(e.message);
        try {
          const s = sessionStorage.getItem('shunlu.center');
          const fallback = s ? JSON.parse(s) : DEFAULT_CENTER;
          setPos((prev) => prev || fallback);
        } catch {
          setPos((prev) => prev || DEFAULT_CENTER);
        }
      });
  }, []);

  useEffect(() => {
    if (!pos) return;
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      api(`/api/geocode?lat=${pos.lat}&lng=${pos.lng}`, { signal: ctrl.signal }).then(setGeo).catch(() => {});
    }, 350);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [pos?.lat, pos?.lng]);

  // 进入确认页或微调地图位置/修改类型时，自动检测 50 米内未整改同类路障
  useEffect(() => {
    if (step !== 'confirm' || !draft || draft.isDemo || !pos || !form) {
      setNearbyIssues([]);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      const qs = new URLSearchParams({
        lat: String(pos.lat),
        lng: String(pos.lng),
        radius: '50',
        category: form.category,
      });
      api<{ items: NearbyIssue[] }>(`/api/issues/nearby?${qs}`, { signal: ctrl.signal })
        .then((r) => {
          const items = r.items || [];
          setNearbyIssues(items);
          const promptKey = `${draft.id}:${items.map((x) => x.id).join(',')}`;
          if (items.length > 0 && promptedDraftKeyRef.current !== promptKey) {
            promptedDraftKeyRef.current = promptKey;
            setDupDismissed(false);
            setDupModalOpen(true);
          }
        })
        .catch(() => {});
    }, 280);
    return () => {
      ctrl.abort();
      window.clearTimeout(t);
    };
  }, [step, draft?.id, draft?.isDemo, pos?.lat, pos?.lng, form?.category]);

  async function onFile(file?: File, source: 'camera' | 'album' | 'demo' = 'camera') {
    if (!file) return;
    const isDemo = source === 'demo';
    const ready = await ensureSession();
    if (!ready) return;
    revokeBlobUrl(preview);
    revokeBlobUrl(draft?.photo);
    revokeBlobUrl(demoPhoto);
    setDemoPhoto('');
    setNearbyIssues([]);
    setDupModalOpen(false);
    setDupDismissed(false);
    promptedDraftKeyRef.current = '';
    setPreview(trackBlobUrl(URL.createObjectURL(file)));
    setStep('analyzing');
    try {
      if (source === 'album') {
        const photoGps = await readPhotoGps(file);
        if (photoGps) {
          setPos(photoGps);
          setPosSource('exif');
          setLocError('');
        } else {
          setPosSource('album_no_exif');
        }
      } else {
        setPosSource('live');
        if (livePos) setPos(livePos);
      }

      const blob = await compressImage(file);
      const fd = new FormData();
      fd.append('image', blob, 'photo.jpg');
      if (isDemo) fd.append('demo', '1');
      const r = await api('/api/analyze', { method: 'POST', body: fd });
      if (!r.accept) {
        setReason(r.reason);
        setStep('rejected');
        return;
      }
      const rawBlobUrl = await fetchAuthedBlobUrl(r.photo);
      if (!mountedRef.current) {
        URL.revokeObjectURL(rawBlobUrl);
        return;
      }
      const blobUrl = trackBlobUrl(rawBlobUrl);
      setDraft({ id: r.draftId, photo: blobUrl, blurredCount: r.blurredCount, isDemo: !!r.isDemo });
      setForm(r.analysis);
      setDemoReport(null);
      setStep('confirm');
    } catch (e) {
      toast((e as Error).message);
      setStep('pick');
    }
  }

  async function runDemoSample() {
    try {
      const res = await fetch('/demo-barrier.jpg');
      if (!res.ok) throw new Error('示例图片加载失败');
      const blob = await res.blob();
      const file = new File([blob], 'demo-barrier.jpg', { type: 'image/jpeg' });
      await onFile(file, 'demo');
    } catch (e) {
      toast((e as Error).message || '示例图加载失败');
    }
  }

  async function confirmExistingDuplicate(item: NearbyIssue) {
    setConfirmingDupId(item.id);
    try {
      if (!item.mine && !item.confirmedByMe) {
        await api(`/api/issues/${item.id}/confirm`, { method: 'POST' });
        toast('已为你点「我也遇到」顶上去，避免重复标记！');
      }
      if (draft && !draft.isDemo) {
        api(`/api/drafts/${draft.id}`, { method: 'DELETE' }).catch(() => {});
      }
      setDupModalOpen(false);
      nav(`/issue/${item.id}`, { replace: true });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setConfirmingDupId(null);
    }
  }

  async function previewDemoReport() {
    if (!draft || !form) return;
    setStep('submitting');
    try {
      const editedBlob = await mosaic.current?.getBlob();
      if (!mountedRef.current) return;
      revokeBlobUrl(demoPhoto);
      const nextDemoPhoto = editedBlob ? trackBlobUrl(URL.createObjectURL(editedBlob)) : draft.photo;
      const r = await api<{ reportText: string; channel: string; department: string }>(`/api/drafts/${draft.id}/preview-report`, {
        method: 'POST',
        json: {
          category: form.category,
          severity: form.severity,
          title: form.title,
          description: form.description,
          address: geo.address || '示范路段人行道盲道处',
        },
      });
      setDemoPhoto(nextDemoPhoto);
      setDemoReport(r);
      setStep('demoDone');
    } catch (e) {
      toast((e as Error).message);
      setStep('confirm');
    }
  }

  async function submit(forceNew = false) {
    if (!draft || !form) return;
    if (draft.isDemo) {
      await previewDemoReport();
      return;
    }
    if (!pos) return;
    if (!forceNew && nearbyIssues.length > 0 && !dupDismissed) {
      setDupModalOpen(true);
      return;
    }
    setStep('submitting');
    try {
      const fd = new FormData();
      fd.append('draftId', draft.id);
      fd.append('category', form.category);
      fd.append('severity', String(form.severity));
      fd.append('title', form.title);
      fd.append('description', form.description);
      fd.append('lat', String(pos.lat));
      fd.append('lng', String(pos.lng));
      fd.append('address', geo.address);
      fd.append('city', geo.city);
      fd.append('district', geo.district);
      const manualRegions = mosaic.current?.getRegions() || [];
      if (manualRegions.length > 0) fd.append('manualRegions', JSON.stringify(manualRegions));
      const r = await api('/api/issues', { method: 'POST', body: fd });
      setDoneId(r.id);
      setDoneChannel(form.channel || '12345');
      setStep('done');
    } catch (e) {
      toast((e as Error).message);
      setStep('confirm');
    }
  }

  const goBack = () => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav(appHomePath()));

  return (
    <div className="safe-bottom min-h-full bg-surface [--sb-pad:7rem]">
      <header className="safe-top sticky top-0 z-20 flex items-center gap-1 border-b border-slate-200/70 bg-white/95 px-2 pb-2 backdrop-blur-md [--st-pad:0.5rem]">
        <button onClick={goBack} className="grid h-10 w-10 place-items-center rounded-full text-slate-700 transition active:scale-90 active:bg-slate-100" aria-label="返回">
          <ChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="text-[17px] font-semibold text-slate-900">记录路障</h1>
        <div className="ml-auto mr-2 flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[12px] text-slate-600">
          <MapPin className="h-3.5 w-3.5 text-brand" />
          <span className="max-w-[140px] truncate">{geo.district || geo.city || (pos ? '已定位' : '定位中…')}</span>
        </div>
      </header>

      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          onFile(f, 'camera');
        }}
      />
      <input
        ref={albumInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          onFile(f, 'album');
        }}
      />

      {step === 'pick' && (
        <CameraViewfinder
          address={geo.address}
          hasPos={!!pos}
          locError={locError}
          onOpenCamera={() => cameraInput.current?.click()}
          onOpenAlbum={() => albumInput.current?.click()}
          onRefreshGeo={async () => {
            const g = await refreshGeo(false);
            if (g) {
              setPos({ lat: g.lat, lng: g.lng });
              setGeo({ address: g.address, city: g.city, district: g.district });
              toast(g.city ? `已更新位置：${g.city}${g.district}` : '位置已更新');
            }
          }}
          onRunDemo={runDemoSample}
        />
      )}

      {(step === 'analyzing' || step === 'rejected') && (
        <div className="page-enter p-4">
          <div className="relative overflow-hidden rounded-3xl bg-slate-900 shadow-md">
            <img src={preview} alt="现场照片预览" className={`max-h-[58vh] w-full object-contain ${step === 'rejected' ? 'opacity-50' : 'opacity-95'}`} />
            {step === 'analyzing' && (
              <>
                <div className="pointer-events-none absolute inset-0 overflow-hidden">
                  <div className="scan-beam h-1/3 w-full border-b-2 border-emerald-400 bg-gradient-to-b from-transparent via-emerald-400/10 to-emerald-400/35 shadow-[0_6px_24px_rgba(52,211,153,0.7)]" />
                </div>
                <div
                  className="absolute inset-x-4 bottom-4 flex items-center justify-center gap-2 rounded-2xl bg-slate-900/75 px-4 py-2.5 text-[14px] font-medium text-white backdrop-blur-md"
                  role="status"
                  aria-live="polite"
                >
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  正在识别问题并保护人脸、车牌隐私…
                </div>
              </>
            )}
          </div>
          {step === 'rejected' && (
            <div className="sheet-up mt-4 rounded-2xl border border-slate-200/80 bg-white p-5 text-center shadow-xs" role="alert">
              <div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-amber-50 text-amber-500">
                <AlertCircle className="h-6 w-6" />
              </div>
              <p className="mt-3 text-[15px] font-medium text-slate-800">{reason}</p>
              <button onClick={() => setStep('pick')} className="mt-4 w-full rounded-xl bg-brand py-3 text-[15px] font-semibold text-white transition active:scale-[0.98] active:bg-brand-dark">
                重新拍一张
              </button>
            </div>
          )}
        </div>
      )}

      {(step === 'confirm' || step === 'submitting') && draft && form && (
        <IssueConfirmForm
          draft={draft}
          form={form}
          onFormChange={setForm}
          categories={config?.categories || []}
          tmapKey={config?.tmapKey}
          pos={pos}
          livePos={livePos}
          posSource={posSource}
          onPosChange={setPos}
          onUseLivePos={() => {
            if (livePos) {
              setPos(livePos);
              setPosSource('live');
            }
          }}
          geo={geo}
          locError={locError}
          isGuest={isGuest}
          submitting={step === 'submitting'}
          mosaicRef={mosaic}
          nearbyIssues={nearbyIssues}
          onOpenDuplicateModal={() => setDupModalOpen(true)}
          onSubmit={() => submit(false)}
        />
      )}

      {dupModalOpen && nearbyIssues.length > 0 && (
        <DuplicateAlertSheet
          items={nearbyIssues}
          confirmingId={confirmingDupId}
          onConfirmExisting={confirmExistingDuplicate}
          onContinueNew={() => {
            setDupDismissed(true);
            setDupModalOpen(false);
          }}
          onClose={() => setDupModalOpen(false)}
        />
      )}

      {step === 'demoDone' && draft && demoReport && (
        <DemoDoneView
          blurredCount={draft.blurredCount}
          photoSrc={demoPhoto || draft.photo}
          reportText={demoReport.reportText}
          channel={demoReport.channel}
          isGuest={isGuest}
          onRestart={() => {
            revokeBlobUrl(draft.photo);
            revokeBlobUrl(demoPhoto);
            setStep('pick');
            setDraft(null);
            setForm(null);
            setDemoReport(null);
            setDemoPhoto('');
          }}
          onUpgrade={() => openAuth('upgrade')}
        />
      )}

      {step === 'done' && (
        <SubmitDoneView
          doneChannel={doneChannel}
          isGuest={isGuest}
          onViewIssue={() => nav(`/issue/${doneId}`, { replace: true })}
          onUpgrade={() => openAuth('upgrade')}
          onTakeAnother={() => {
            setStep('pick');
            setDraft(null);
            setForm(null);
          }}
        />
      )}
    </div>
  );
}
