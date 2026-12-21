import { catalogExportUrl, copyToClipboard } from '@/shared/api/client';
import {
  useAddTagAliasMutation,
  useAddTaxonomyTermMutation,
  useIngestCatalogReferenceMutation,
  useTagGovernanceQuery,
} from '@/shared/api/queries';
import type { CatalogSaveScope, TaxonomyAxis } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button, LinkButton } from '@/shared/ui/Button';
import {
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  GitMerge,
  ImagePlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tags,
  Terminal,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';

const TAXONOMY_AXES: Array<{ value: TaxonomyAxis; label: string }> = [
  { value: 'lineage', label: 'lineage（谱系）' },
  { value: 'medium', label: 'medium（媒介）' },
  { value: 'emotion', label: 'emotion（情绪）' },
  { value: 'polarity', label: 'polarity（极性）' },
  { value: 'topology', label: 'topology（拓扑）' },
];

const POLARITY_OPTIONS = ['light-warm', 'light-cool', 'dark-warm', 'dark-cool', 'chromatic-bold'];

const RESTORE_CLI_CMD = 'genimages catalog import --file genimages-catalog-snapshot.tar.gz';

const FIELD_CLS =
  'h-8 w-full min-w-0 rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)]';

function slugifyId(raw: string): string {
  const ascii = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `ref-${Date.now().toString(36).slice(-5)}`;
}

export interface CatalogGovernancePanelProps {
  lineageOptions?: string[];
  emotionOptions?: string[];
}

export function CatalogGovernancePanel({
  lineageOptions = [],
  emotionOptions = [],
}: CatalogGovernancePanelProps) {
  const showToast = useToastStore((s) => s.showToast);
  const govQuery = useTagGovernanceQuery(true);
  const addTermMutation = useAddTaxonomyTermMutation();
  const addAliasMutation = useAddTagAliasMutation();
  const ingestMutation = useIngestCatalogReferenceMutation();

  // Section 1: Tag Governance state
  const [candidateAxes, setCandidateAxes] = useState<Record<string, string>>({});
  const [promoteScope, setPromoteScope] = useState<CatalogSaveScope>('global');
  const [promotingTag, setPromotingTag] = useState<string | null>(null);
  const [aliasInput, setAliasInput] = useState('');
  const [canonicalInput, setCanonicalInput] = useState('');
  const [aliasScope, setAliasScope] = useState<CatalogSaveScope>('global');
  const [applyingSuggestion, setApplyingSuggestion] = useState<string | null>(null);

  // Section 2: Catalog Ingest state
  const [imagePath, setImagePath] = useState('');
  const [worldName, setWorldName] = useState('');
  const [worldId, setWorldId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [worldForm, setWorldForm] = useState('');
  const [familyLineage, setFamilyLineage] = useState('');
  const [polarity, setPolarity] = useState('light-warm');
  const [emotionInput, setEmotionInput] = useState('');
  const [ingestScope, setIngestScope] = useState<CatalogSaveScope>('global');
  const [lastIngestResult, setLastIngestResult] = useState<{ id: string; savedTo: string } | null>(null);

  // Section 3: Snapshot copy state
  const [copiedRestore, setCopiedRestore] = useState(false);

  const report = govQuery.data?.governance;
  const candidates = report?.promotion_candidates ?? [];
  const aliasSuggestions = report?.alias_suggestions ?? [];
  const existingAliases = Object.entries(govQuery.data?.aliases ?? {});

  const handlePromote = async (tag: string, value: string, defaultAxis: string) => {
    const axis = candidateAxes[tag] || defaultAxis || 'medium';
    setPromotingTag(tag);
    try {
      await addTermMutation.mutateAsync({ axis, term: value, scope: promoteScope });
      showToast(`已将「${value}」晋升至 ${axis} 词表 (${promoteScope})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '晋升词表失败');
    } finally {
      setPromotingTag(null);
    }
  };

  const handleAliasSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const alias = aliasInput.trim();
    const canonical = canonicalInput.trim();
    if (!alias || !canonical) {
      showToast('请同时填写同义词（alias）和标准词（canonical）');
      return;
    }
    if (alias === canonical) {
      showToast('同义词与标准词不能相同');
      return;
    }
    try {
      await addAliasMutation.mutateAsync({ alias, canonical, scope: aliasScope });
      showToast(`已归并同义词：${alias} → ${canonical}`);
      setAliasInput('');
      setCanonicalInput('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '同义词归并失败');
    }
  };

  const handleApplySuggestion = async (fromTag: string, toTag: string) => {
    const key = `${fromTag}->${toTag}`;
    setApplyingSuggestion(key);
    try {
      await addAliasMutation.mutateAsync({ alias: fromTag, canonical: toTag, scope: aliasScope });
      showToast(`已应用建议：${fromTag} → ${toTag}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '应用同义词建议失败');
    } finally {
      setApplyingSuggestion(null);
    }
  };

  const handleIngestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedPath = imagePath.trim();
    const trimmedName = worldName.trim();
    if (!trimmedPath || !trimmedName) {
      showToast('请填写参考图路径与视觉标本名称');
      return;
    }
    const resolvedId = (idTouched ? worldId.trim() : slugifyId(trimmedName)) || slugifyId(trimmedName);
    const resolvedForm = worldForm.trim() || `${trimmedName} — external curated visual specimen`;
    const emotions = emotionInput
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const resolvedLineage = familyLineage.trim();

    const payload: Record<string, unknown> = {
      image_path: trimmedPath,
      id: resolvedId,
      name: trimmedName,
      form: resolvedForm,
      scope: ingestScope,
      allow_as_explore_ref: false,
      facets: {
        ...(resolvedLineage ? { lineage: resolvedLineage } : {}),
        ...(polarity ? { polarity } : {}),
        ...(emotions.length > 0 ? { emotion: emotions } : {}),
      },
      ...(resolvedLineage ? { family_id: resolvedLineage } : {}),
    };

    try {
      const res = await ingestMutation.mutateAsync(payload);
      setLastIngestResult({ id: res.world.id, savedTo: res.saved_to });
      showToast(`外部标本已入库：${res.world.name} (${res.world.id})`);
      setImagePath('');
      setWorldName('');
      setWorldId('');
      setIdTouched(false);
      setWorldForm('');
      setEmotionInput('');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '外部参考入库失败');
    }
  };

  const handleCopyRestore = () => {
    void copyToClipboard(RESTORE_CLI_CMD, '已复制图谱快照恢复命令');
    setCopiedRestore(true);
    window.setTimeout(() => setCopiedRestore(false), 1800);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {/* Section 1: Tag Governance */}
      <section
        aria-label="标签自治理"
        className="flex min-w-0 flex-col gap-4 rounded-[16px] border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="min-w-0">
            <h3 className="m-0 inline-flex items-center gap-1.5 text-[14.5px] font-semibold tracking-tight text-[var(--text)]">
              <Tags className="h-4 w-4 text-[var(--accent)]" />
              标签自治理（Tag Governance）
            </h3>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              将高频野生标签一键晋升至 5 轴受控词表，或归并近义标签消除检索碎片。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="词表晋升作用域"
              value={promoteScope}
              onChange={(e) => setPromoteScope(e.target.value as CatalogSaveScope)}
              className="h-8 cursor-pointer rounded-[9px] border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="global">作用域：global</option>
              <option value="local">作用域：local</option>
            </select>
            <Button
              variant="ghost"
              onClick={() => void govQuery.refetch()}
              disabled={govQuery.isFetching}
              className="min-h-8 px-2.5 py-1 text-[12px]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${govQuery.isFetching ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </div>
        </div>

        {/* Compact KPI Strip */}
        {report && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
              <div className="text-[11px] text-[var(--muted)]">唯一标签总数</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-[var(--text)] tabular-nums">
                {report.total_unique_tags}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
              <div className="text-[11px] text-[var(--muted)]">高频晋升候选</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-[var(--accent)] tabular-nums">
                {candidates.length}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
              <div className="text-[11px] text-[var(--muted)]">近义词归并建议</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-[var(--tone-amber-text)] tabular-nums">
                {aliasSuggestions.length}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
              <div className="text-[11px] text-[var(--muted)]">单次孤立标签</div>
              <div className="mt-0.5 font-mono text-[16px] font-bold text-[var(--text-2)] tabular-nums">
                {report.singleton_tags_count}
              </div>
            </div>
          </div>
        )}

        {/* Promotion Candidates List */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="m-0 text-[12.5px] font-semibold text-[var(--text)]">高频词表晋升候选</h4>
            <span className="text-[11px] text-[var(--muted)]">
              频次 ≥ {report?.min_count ?? 3} 且尚未录入 5 轴受控词表
            </span>
          </div>

          {govQuery.isError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2.5 text-[12px] text-[var(--danger)]">
              <span>
                加载标签治理报告失败：
                {govQuery.error instanceof Error ? govQuery.error.message : '未知错误'}
              </span>
              <Button
                variant="ghost"
                onClick={() => void govQuery.refetch()}
                className="min-h-7 px-2 text-[11.5px]"
              >
                重试
              </Button>
            </div>
          ) : govQuery.isLoading ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {['p1', 'p2'].map((k) => (
                <div
                  key={k}
                  className="h-12 animate-pulse rounded-xl border border-[var(--border)] bg-[var(--panel-2)]"
                />
              ))}
            </div>
          ) : candidates.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-3.5 py-3 text-[12px] text-[var(--muted)]">
              <CheckCircle2 className="h-4 w-4 flex-none text-[var(--tone-emerald-text)]" />
              当前没有待晋升的高频野生标签，5 轴受控词表状态健康。
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/40 p-0">
              {candidates.map((cand) => {
                const selectedAxis = candidateAxes[cand.tag] || cand.target_axis || 'medium';
                const isPromoting = promotingTag === cand.tag && addTermMutation.isPending;
                return (
                  <li key={cand.tag} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <code className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[11.5px] font-medium text-[var(--text)]">
                        {cand.tag}
                      </code>
                      <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent)] tabular-nums">
                        ×{cand.count}
                      </span>
                      <span className="text-[11px] text-[var(--muted)]">
                        词条：<strong className="font-mono text-[var(--text-2)]">{cand.value}</strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`选择 ${cand.tag} 晋升目标轴`}
                        value={selectedAxis}
                        onChange={(e) =>
                          setCandidateAxes((prev) => ({ ...prev, [cand.tag]: e.target.value }))
                        }
                        className="h-8 cursor-pointer rounded-[8px] border border-[var(--border)] bg-[var(--panel)] px-2 font-mono text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      >
                        {TAXONOMY_AXES.map((ax) => (
                          <option key={ax.value} value={ax.value}>
                            {ax.label}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="primary"
                        disabled={isPromoting}
                        onClick={() => void handlePromote(cand.tag, cand.value, cand.target_axis)}
                        className="min-h-8 px-2.5 py-1 text-[11.5px]"
                      >
                        {isPromoting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        晋升词表
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Synonym Alias Merge */}
        <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text)]">
              <GitMerge className="h-3.5 w-3.5 text-[var(--accent)]" />
              同义词归并（Alias → Canonical）
            </h4>
            {existingAliases.length > 0 && (
              <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                已配置 {existingAliases.length} 条映射
              </span>
            )}
          </div>

          {aliasSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {aliasSuggestions.slice(0, 6).map((sug) => {
                const key = `${sug.from}->${sug.to}`;
                const busy = applyingSuggestion === key && addAliasMutation.isPending;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApplySuggestion(sug.from, sug.to)}
                    title={`${sug.reason} · 点击一键归并`}
                    className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/70 px-2 py-1 font-mono text-[11px] text-[var(--tone-amber-text)] transition-colors hover:bg-[var(--tone-amber-bg)] disabled:opacity-50"
                  >
                    <span>{sug.from}</span>
                    <ArrowRight className="h-3 w-3 flex-none" />
                    <span className="font-semibold">{sug.to}</span>
                  </button>
                );
              })}
            </div>
          )}

          <form
            onSubmit={(e) => void handleAliasSubmit(e)}
            className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_1fr_auto_auto] sm:items-center"
          >
            <input
              type="text"
              aria-label="待归并同义词 alias"
              value={aliasInput}
              onChange={(e) => setAliasInput(e.target.value)}
              placeholder="同义词 alias，如 mood:minimalist"
              className={FIELD_CLS}
            />
            <span className="hidden text-center text-[var(--muted)] sm:inline" aria-hidden="true">
              <ArrowRight className="h-3.5 w-3.5" />
            </span>
            <input
              type="text"
              aria-label="目标标准词 canonical"
              value={canonicalInput}
              onChange={(e) => setCanonicalInput(e.target.value)}
              placeholder="标准词 canonical，如 mood:minimal"
              className={FIELD_CLS}
            />
            <select
              aria-label="同义词归并作用域"
              value={aliasScope}
              onChange={(e) => setAliasScope(e.target.value as CatalogSaveScope)}
              className="h-8 cursor-pointer rounded-[9px] border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="global">global</option>
              <option value="local">local</option>
            </select>
            <Button
              type="submit"
              variant="ghost"
              disabled={addAliasMutation.isPending}
              className="min-h-8 px-3 py-1 text-[12px]"
            >
              {addAliasMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitMerge className="h-3.5 w-3.5" />
              )}
              归并同义词
            </Button>
          </form>

          {existingAliases.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {existingAliases.slice(0, 10).map(([from, to]) => (
                <span
                  key={from}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                >
                  <span>{from}</span>
                  <span className="text-[var(--muted)]">→</span>
                  <span className="text-[var(--text)]">{to}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Section 2: Catalog Ingest */}
      <section
        aria-label="外部审美采集"
        className="flex min-w-0 flex-col gap-3.5 rounded-[16px] border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div className="min-w-0">
            <h3 className="m-0 inline-flex items-center gap-1.5 text-[14.5px] font-semibold tracking-tight text-[var(--text)]">
              <ImagePlus className="h-4 w-4 text-[var(--accent)]" />
              外部审美采集（Catalog Ingest）
            </h3>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              将外部设计稿或实拍摄影作品转码为自包含 WebP 情绪标本并提取像素色板录入美学图谱。
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-2)]">
            <ShieldCheck className="h-3 w-3 text-[var(--tone-emerald-text)]" />
            allow_as_explore_ref = false
          </span>
        </div>

        <form onSubmit={(e) => void handleIngestSubmit(e)} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">
                参考图本地路径（image_path）*
              </span>
              <input
                type="text"
                required
                value={imagePath}
                onChange={(e) => setImagePath(e.target.value)}
                placeholder="例如：/home/user/refs/swiss-poster-specimen.png"
                className={`${FIELD_CLS} font-mono`}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">标本名称（name）*</span>
              <input
                type="text"
                required
                value={worldName}
                onChange={(e) => {
                  const next = e.target.value;
                  setWorldName(next);
                  if (!idTouched) {
                    setWorldId(next.trim() ? slugifyId(next) : '');
                  }
                }}
                placeholder="例如：Kyoto Indigo Print"
                className={FIELD_CLS}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">世界 ID（slug）</span>
              <input
                type="text"
                value={worldId}
                onChange={(e) => {
                  setIdTouched(true);
                  setWorldId(e.target.value);
                }}
                placeholder="自动根据名称生成，如 kyoto-indigo-print"
                className={`${FIELD_CLS} font-mono`}
              />
            </label>

            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">视觉形态摘要（form）</span>
              <input
                type="text"
                value={worldForm}
                onChange={(e) => setWorldForm(e.target.value)}
                placeholder="简述材质、构图与光影特征（留空时自动生成默认摘要）"
                className={FIELD_CLS}
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">
                所属家族 / 谱系（family_id / lineage）
              </span>
              <input
                type="text"
                list="atlas-lineage-options"
                value={familyLineage}
                onChange={(e) => setFamilyLineage(e.target.value)}
                placeholder="留空自动推断，或选择已有谱系"
                className={`${FIELD_CLS} font-mono`}
              />
              <datalist id="atlas-lineage-options">
                {lineageOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">明暗极性（polarity）</span>
              <select
                value={polarity}
                onChange={(e) => setPolarity(e.target.value)}
                className={`${FIELD_CLS} cursor-pointer font-mono`}
              >
                {POLARITY_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">
                情绪标签（emotion，逗号分隔）
              </span>
              <input
                type="text"
                list="atlas-emotion-options"
                value={emotionInput}
                onChange={(e) => setEmotionInput(e.target.value)}
                placeholder="例如：poetic, tactile-warm"
                className={`${FIELD_CLS} font-mono`}
              />
              <datalist id="atlas-emotion-options">
                {emotionOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[11.5px] font-medium text-[var(--text-2)]">写入作用域（scope）</span>
              <select
                value={ingestScope}
                onChange={(e) => setIngestScope(e.target.value as CatalogSaveScope)}
                className={`${FIELD_CLS} cursor-pointer font-mono`}
              >
                <option value="global">global（用户全局图谱）</option>
                <option value="local">local（当前工作区）</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="m-0 text-[11px] text-[var(--muted)]">
              外部标本默认仅作视觉情绪卡存档（不自动作为探索垫图参考）。
            </p>
            <Button
              type="submit"
              variant="primary"
              disabled={ingestMutation.isPending}
              className="min-h-8 px-3.5 py-1.5 text-[12px]"
            >
              {ingestMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ImagePlus className="h-3.5 w-3.5" />
              )}
              采集入库
            </Button>
          </div>
        </form>

        {lastIngestResult && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/60 px-3 py-2 text-[11.5px] text-[var(--tone-emerald-text)]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 flex-none" />
              已入库世界 <strong className="font-mono">{lastIngestResult.id}</strong>
            </span>
            <span className="max-w-full truncate font-mono text-[10.5px] opacity-85">
              {lastIngestResult.savedTo}
            </span>
          </div>
        )}
      </section>

      {/* Section 3: Snapshot Backup */}
      <section
        aria-label="全局图谱快照"
        className="flex min-w-0 flex-col gap-3.5 rounded-[16px] border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="m-0 inline-flex items-center gap-1.5 text-[14.5px] font-semibold tracking-tight text-[var(--text)]">
              <Archive className="h-4 w-4 text-[var(--accent)]" />
              全局图谱快照（Snapshot Backup）
            </h3>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              打包导出自定义视觉世界、受控词表、同义词表、已验证代码配方及标本卡片，便于跨机迁移或灾备恢复。
            </p>
          </div>
          <LinkButton
            variant="primary"
            href={catalogExportUrl()}
            download="genimages-catalog-snapshot.tar.gz"
            className="min-h-8 flex-none px-3.5 py-1.5 text-[12px]"
          >
            <Download className="h-3.5 w-3.5" />
            下载图谱快照 (.tar.gz)
          </LinkButton>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Terminal className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
            <code className="max-w-full truncate font-mono text-[11.5px] text-[var(--text-2)]">
              {RESTORE_CLI_CMD}
            </code>
          </div>
          <Button
            variant={copiedRestore ? 'mini-accent' : 'mini'}
            onClick={handleCopyRestore}
            className="min-h-7 flex-none px-2.5 text-[11px]"
          >
            {copiedRestore ? (
              <>
                <Check className="h-3 w-3" />
                已复制
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                复制恢复命令
              </>
            )}
          </Button>
        </div>
      </section>
    </div>
  );
}
