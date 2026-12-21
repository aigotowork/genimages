import {
  PLATFORM_OPTIONS,
  SURFACE_MODE_OPTIONS,
  defaultBuildPathForMode,
  formatListText,
  parseListText,
} from '@/features/design-system/model';
import { usePatchGroupProductMutation } from '@/shared/api/queries';
import type { PlatformType, ProductProfile, SurfaceMode } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { Check, Loader2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

const INPUT_CLS =
  'w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--panel)]';

const LABEL_CLS = 'mb-1 block text-[11px] font-medium text-[var(--muted)]';

export function ProductProfileTab({
  group,
  product,
}: {
  group: string;
  product: ProductProfile;
}) {
  const showToast = useToastStore((s) => s.showToast);
  const saveProduct = usePatchGroupProductMutation();

  const [title, setTitle] = useState(product.title || group);
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>(product.surface_mode || 'operate');
  const [platform, setPlatform] = useState<PlatformType>(product.platform || 'web');
  const [audience, setAudience] = useState(product.audience || '');
  const [coreJobs, setCoreJobs] = useState(formatListText(product.core_jobs));
  const [constraints, setConstraints] = useState(formatListText(product.constraints));
  const [nonGoals, setNonGoals] = useState(formatListText(product.non_goals));

  useEffect(() => {
    setTitle(product.title || group);
    setSurfaceMode(product.surface_mode || 'operate');
    setPlatform(product.platform || 'web');
    setAudience(product.audience || '');
    setCoreJobs(formatListText(product.core_jobs));
    setConstraints(formatListText(product.constraints));
    setNonGoals(formatListText(product.non_goals));
  }, [group, product]);

  const buildPath = defaultBuildPathForMode(surfaceMode);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await saveProduct.mutateAsync({
        group,
        payload: {
          group,
          title: title.trim() || group,
          surface_mode: surfaceMode,
          platform,
          audience: audience.trim(),
          core_jobs: parseListText(coreJobs),
          constraints: parseListText(constraints),
          non_goals: parseListText(nonGoals),
        },
      });
      showToast('已保存产品画像');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存产品画像失败');
    }
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={LABEL_CLS}>产品名称 (title)</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={group}
            className={INPUT_CLS}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLS}>目标平台 (platform)</span>
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PlatformType)}
            className={INPUT_CLS}
          >
            {PLATFORM_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">页面主用途 (surface_mode)</span>
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
              buildPath === 'comp-led'
                ? 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]'
                : 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]'
            }`}
          >
            {buildPath === 'comp-led' ? 'Comp-led 视觉主导' : 'Code-led 结构主导'}
          </span>
        </div>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {SURFACE_MODE_OPTIONS.map((opt) => {
            const active = surfaceMode === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setSurfaceMode(opt.value)}
                className={`flex cursor-pointer flex-col gap-0.5 rounded-[10px] border px-2.5 py-2 text-left transition-colors ${
                  active
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[12px] font-semibold">{opt.label}</span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">{opt.buildPath}</span>
                </div>
                <span className="text-[11px] text-[var(--muted)]">{opt.hint}</span>
              </button>
            );
          })}
        </div>
      </div>

      <label className="block">
        <span className={LABEL_CLS}>目标用户 (audience)</span>
        <input
          type="text"
          value={audience}
          onChange={(e) => setAudience(e.target.value)}
          placeholder="例如：视觉设计师、独立开发者与协作 Agent"
          className={INPUT_CLS}
        />
      </label>

      <label className="block">
        <span className={LABEL_CLS}>核心任务 (core_jobs，每行或逗号分隔)</span>
        <textarea
          rows={3}
          value={coreJobs}
          onChange={(e) => setCoreJobs(e.target.value)}
          placeholder="每行一条核心用户任务"
          className={`${INPUT_CLS} resize-y`}
        />
      </label>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className={LABEL_CLS}>硬约束 (constraints)</span>
          <textarea
            rows={3}
            value={constraints}
            onChange={(e) => setConstraints(e.target.value)}
            placeholder="如：禁止大卡片堆砌、支持 390px 窄屏"
            className={`${INPUT_CLS} resize-y`}
          />
        </label>
        <label className="block">
          <span className={LABEL_CLS}>非目标 (non_goals)</span>
          <textarea
            rows={3}
            value={nonGoals}
            onChange={(e) => setNonGoals(e.target.value)}
            placeholder="明确不做的范围"
            className={`${INPUT_CLS} resize-y`}
          />
        </label>
      </div>

      <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
        <span className="text-[11px] text-[var(--muted)]">
          {product.updated_at ? `上次更新：${product.updated_at.slice(0, 19).replace('T', ' ')}` : '尚未保存'}
        </span>
        <Button
          type="submit"
          variant="primary"
          disabled={saveProduct.isPending}
          className="px-3 py-1.5 text-xs"
        >
          {saveProduct.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          保存产品画像
        </Button>
      </div>
    </form>
  );
}
