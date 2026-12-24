import { Check, Copy, ExternalLink, FileText, Phone, UserPen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../lib/store';

/** 反映文本卡片：用本机「举报资料卡」替换占位符，个人信息不上传；默认折叠资料表单降低首屏干扰 */
export default function ReportTextCard({
  text,
  channel,
  onReported,
  reported,
  fixed = false,
  busy = false,
  previewMode = false,
}: {
  text: string;
  channel: string;
  onReported?: () => void;
  reported?: boolean;
  fixed?: boolean;
  busy?: boolean;
  previewMode?: boolean;
}) {
  const { profile, saveProfile, toast } = useApp();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);

  useEffect(() => {
    setName(profile.name);
    setPhone(profile.phone);
  }, [profile.name, profile.phone]);

  const filled = text.replaceAll('【姓名】', profile.name || '【姓名】').replaceAll('【电话】', profile.phone || '【电话】');

  async function copy() {
    try {
      await navigator.clipboard.writeText(filled);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = filled;
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      ta.remove();
      if (!copied) {
        toast('复制失败，请长按上方文本手动复制');
        return;
      }
    }
    toast(`已复制，可粘贴到 ${channel} 平台或念给接线员`);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-[15px] font-bold text-ink">
          <FileText className="h-4 w-4 text-brand" />
          {channel} 反映文本
        </h2>
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => setEditing((v) => !v)}
          className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-brand hover:bg-brand-soft"
        >
          <UserPen className="h-3.5 w-3.5" />
          {editing ? '收起资料' : profile.name ? '修改联系人' : '填入姓名电话'}
        </button>
      </div>

      {editing && (
        <div className="mt-3 space-y-2.5 border-y border-slate-100 py-3">
          <p className="text-[12px] text-slate-600">举报资料仅保存在当前手机本地，不会上传服务器</p>
          <div className="flex gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="姓名"
              className="min-h-11 w-1/3 rounded-xl border border-slate-200 bg-surface px-3 text-[14px] text-ink outline-none focus:border-brand focus:bg-white"
              aria-label="姓名"
            />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="联系电话"
              inputMode="tel"
              className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-surface px-3 text-[14px] text-ink outline-none focus:border-brand focus:bg-white"
              aria-label="联系电话"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              saveProfile({ name: name.trim(), phone: phone.trim() });
              setEditing(false);
              toast('已保存到本机');
            }}
            className="min-h-11 w-full rounded-xl bg-brand text-[14px] font-semibold text-white active:bg-brand-dark"
          >
            保存到本机
          </button>
        </div>
      )}

      <p className="mt-3 whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-surface p-3.5 text-[14px] leading-relaxed text-ink">
        {filled}
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2.5 text-[14px]">
        <button
          type="button"
          onClick={copy}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand font-semibold text-white active:bg-brand-dark"
        >
          <Copy className="h-4 w-4" />
          复制文本
        </button>
        {channel === '12315' ? (
          <a
            href="https://www.12315.cn/"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-brand bg-white font-semibold text-brand active:bg-brand-soft"
          >
            <ExternalLink className="h-4 w-4" />
            打开 12315
          </a>
        ) : (
          <a
            href="tel:12345"
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-brand bg-white font-semibold text-brand active:bg-brand-soft"
          >
            <Phone className="h-4 w-4" />
            拨打 12345
          </a>
        )}
      </div>

      <p className="mt-2.5 text-[12.5px] leading-relaxed text-slate-600">
        也可在微信搜索「{channel === '12315' ? '全国12315平台' : '12345'}」小程序提交，或通过最高检「益心为公」小程序提交公益诉讼线索。
      </p>

      {previewMode ? (
        <p className="mt-3 rounded-xl border border-brand/20 bg-brand-soft px-3 py-2 text-center text-[12.5px] font-medium text-brand">
          示例图试玩预览：已完整走通 AI 识别、打码与文书生成，不会写入公共地图
        </p>
      ) : (
        <button
          type="button"
          onClick={onReported}
          disabled={busy || reported || fixed}
          className={`mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-[14px] font-semibold transition ${
            busy || reported || fixed
              ? 'bg-slate-100 text-slate-600'
              : 'bg-amber-700 text-white active:bg-amber-800'
          }`}
        >
          {(reported || fixed) && <Check className="h-4 w-4" />}
          {fixed ? '该问题已整改完成，无需再反映' : reported ? '已标记为「已反映」' : '我已向相关部门反映（积分 +5）'}
        </button>
      )}
    </section>
  );
}
