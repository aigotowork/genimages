import { apiFetch, copyToClipboard, fetchGroupTokens } from '@/shared/api/client';
import { usePatchProductConceptMutation } from '@/shared/api/queries';
import type { LifecycleStatus, Persona, ProductProjectSnapshot, TokenExportFormat } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import {
  ArrowUpRight,
  Boxes,
  Check,
  Code2,
  Copy,
  Edit3,
  FileText,
  Palette,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export interface ProductFoundationsViewProps {
  project: ProductProjectSnapshot;
  onSelectSlice: (screenId: string) => void;
}

type FoundationsTab = 'brief' | 'tokens' | 'domain';

interface PersonaDraft {
  persona_id: string;
  name: string;
  role: string;
  context: string;
  goalsText: string;
  painPointsText: string;
}

const COLOR_GROUP_ORDER = ['背景与表面', '文字与层级', '强调与状态', '其他色值'] as const;

function classifyColorToken(key: string): (typeof COLOR_GROUP_ORDER)[number] {
  const k = key.toLowerCase();
  if (/(bg|surface|canvas|panel|paper|card|mat|ground|base)/.test(k)) return '背景与表面';
  if (/(text|ink|fg|foreground|muted|label|body|heading|border|line)/.test(k)) return '文字与层级';
  if (/(accent|primary|secondary|brand|warn|error|danger|success|ok|amber|emerald|gold|highlight)/.test(k)) {
    return '强调与状态';
  }
  return '其他色值';
}

function toPersonaDrafts(list: Persona[] | undefined): PersonaDraft[] {
  return (list ?? []).map((p) => ({
    persona_id: p.persona_id,
    name: p.name,
    role: p.role,
    context: p.context,
    goalsText: p.goals.join('\n'),
    painPointsText: p.pain_points.join('\n'),
  }));
}

function parseLines(raw: string): string[] {
  return raw
    .split(/[\n；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clampPreviewFontSize(raw: string): string {
  const match = raw.match(/([0-9.]+)\s*(px|rem|em)/i);
  if (!match) return '16px';
  const num = Number.parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  const px = unit === 'px' ? num : num * 16;
  const clamped = Math.max(11, Math.min(36, Math.round(px)));
  return `${clamped}px`;
}

function renderMarkdownLines(md: string) {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  return lines.map((rawLine, idx) => {
    const line = rawLine.trim();
    const key = `md-${idx}`;
    if (!line) return <div key={key} className="h-2" />;
    if (line.startsWith('### ')) {
      return (
        <h4 key={key} className="m-0 mt-3 text-[13.5px] font-semibold text-[var(--text)]">
          {renderInlineMarkdown(line.slice(4))}
        </h4>
      );
    }
    if (line.startsWith('## ')) {
      return (
        <h3 key={key} className="m-0 mt-4 text-[15px] font-semibold tracking-tight text-[var(--text)]">
          {renderInlineMarkdown(line.slice(3))}
        </h3>
      );
    }
    if (line.startsWith('# ')) {
      return (
        <h2 key={key} className="m-0 mt-4 text-[17px] font-semibold tracking-tight text-[var(--text)]">
          {renderInlineMarkdown(line.slice(2))}
        </h2>
      );
    }
    if (/^[-*•]\s+/.test(line)) {
      return (
        <div
          key={key}
          className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-[var(--text-2)]"
        >
          <span className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-[var(--accent)]" />
          <span>{renderInlineMarkdown(line.replace(/^[-*•]\s+/, ''))}</span>
        </div>
      );
    }
    if (line.startsWith('> ')) {
      return (
        <blockquote
          key={key}
          className="m-0 border-l-2 border-[var(--accent)]/60 pl-3 text-[13px] leading-relaxed text-[var(--text-2)] italic"
        >
          {renderInlineMarkdown(line.slice(2))}
        </blockquote>
      );
    }
    return (
      <p key={key} className="m-0 text-[13.5px] leading-relaxed text-[var(--text-2)]">
        {renderInlineMarkdown(line)}
      </p>
    );
  });
}

export function ProductFoundationsView({ project, onSelectSlice }: ProductFoundationsViewProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const saveConcept = usePatchProductConceptMutation();

  const [tab, setTab] = useState<FoundationsTab>('brief');

  // Brief inline editor state
  const concept = project.concept;
  const [editingBrief, setEditingBrief] = useState(false);
  const [vision, setVision] = useState(concept.vision);
  const [valueProp, setValueProp] = useState(concept.value_proposition);
  const [audience, setAudience] = useState(concept.audience);
  const [bodyMd, setBodyMd] = useState(concept.body_md ?? '');
  const [status, setStatus] = useState<LifecycleStatus>(concept.status ?? 'draft');
  const [principlesText, setPrinciplesText] = useState(concept.experience_principles.join('\n'));
  const [antiGoalsText, setAntiGoalsText] = useState(concept.anti_goals.join('\n'));
  const [personaDrafts, setPersonaDrafts] = useState<PersonaDraft[]>(() => toPersonaDrafts(concept.personas));

  // Token export state
  const [exportingFmt, setExportingFmt] = useState<TokenExportFormat | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // TypeScript contract export state
  const [tsLoading, setTsLoading] = useState(false);
  const [tsExport, setTsExport] = useState<{ filename: string; typescript: string } | null>(null);

  useEffect(() => {
    if (project.id) {
      setEditingBrief(false);
      setTsExport(null);
    }
  }, [project.id]);

  useEffect(() => {
    setVision(concept.vision);
    setValueProp(concept.value_proposition);
    setAudience(concept.audience);
    setBodyMd(concept.body_md ?? '');
    setStatus(concept.status ?? 'draft');
    setPrinciplesText(concept.experience_principles.join('\n'));
    setAntiGoalsText(concept.anti_goals.join('\n'));
    setPersonaDrafts(toPersonaDrafts(concept.personas));
  }, [concept]);

  const screenTitleMap = useMemo(
    () => new Map(project.flow.nodes.map((n) => [n.screen_id, n.title])),
    [project.flow.nodes],
  );

  // Design System tokens
  const ds = project.design_system;
  const colors = useMemo(() => Object.entries(ds?.tokens?.colors ?? {}), [ds?.tokens?.colors]);
  const fonts = useMemo(() => Object.entries(ds?.tokens?.fonts ?? {}), [ds?.tokens?.fonts]);
  const fontSizes = useMemo(() => Object.entries(ds?.tokens?.font_sizes ?? {}), [ds?.tokens?.font_sizes]);
  const spacing = useMemo(() => Object.entries(ds?.tokens?.spacing ?? {}), [ds?.tokens?.spacing]);
  const radii = useMemo(() => Object.entries(ds?.tokens?.radii ?? {}), [ds?.tokens?.radii]);
  const motionRule = ds?.grammar?.responsive_motion?.trim() || '';
  const primaryFontFamily = fonts[0]?.[1] || 'inherit';

  const groupedColors = useMemo(() => {
    const map = new Map<string, Array<[string, string]>>();
    for (const pair of colors) {
      const grp = classifyColorToken(pair[0]);
      const arr = map.get(grp) ?? [];
      arr.push(pair);
      map.set(grp, arr);
    }
    return COLOR_GROUP_ORDER.map((label) => ({ label, items: map.get(label) ?? [] })).filter(
      (g) => g.items.length > 0,
    );
  }, [colors]);

  const entities = project.architecture?.entities ?? [];
  const rules = project.architecture?.rules ?? [];
  const journeys = project.architecture?.journeys ?? [];

  const handleSaveBrief = async () => {
    const cleanedPersonas: Persona[] = personaDrafts
      .filter((p) => p.name.trim())
      .map((p) => ({
        persona_id: p.persona_id,
        name: p.name.trim(),
        role: p.role.trim(),
        context: p.context.trim(),
        goals: parseLines(p.goalsText),
        pain_points: parseLines(p.painPointsText),
      }));
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          vision: vision.trim(),
          value_proposition: valueProp.trim(),
          audience: audience.trim(),
          body_md: bodyMd,
          status,
          experience_principles: parseLines(principlesText),
          anti_goals: parseLines(antiGoalsText),
          personas: cleanedPersonas,
        },
      });
      setEditingBrief(false);
      showToast('已保存产品简报');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存简报失败');
    }
  };

  const handleCopyColor = async (token: string, hex: string) => {
    await copyToClipboard(hex, `已复制 ${token}: ${hex}`);
    setCopiedToken(token);
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? null : prev));
    }, 1200);
  };

  const handleExportTokens = async (fmt: TokenExportFormat) => {
    if (!project.visual_group) {
      showToast('尚未关联视觉分组，无法导出 Design Tokens');
      return;
    }
    setExportingFmt(fmt);
    try {
      const res = await fetchGroupTokens(project.visual_group, fmt);
      await copyToClipboard(res.content, `已复制 ${fmt.toUpperCase()} Design Tokens`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 Token 失败');
    } finally {
      setExportingFmt(null);
    }
  };

  const handleExportTypeScript = async () => {
    setTsLoading(true);
    try {
      const res = await apiFetch<{ project_id: string; filename: string; typescript: string }>(
        `/api/products/${encodeURIComponent(project.id)}/export/types`,
      );
      setTsExport({
        filename: res.filename || `${project.id}.contracts.ts`,
        typescript: res.typescript || '',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 TypeScript 契约失败');
    } finally {
      setTsLoading(false);
    }
  };

  const SUBTABS: Array<{ id: FoundationsTab; label: string; icon: typeof FileText; count?: number }> = [
    { id: 'brief', label: '产品简报', icon: FileText },
    {
      id: 'tokens',
      label: '设计系统与 Token',
      icon: Palette,
      count: colors.length + project.components.length,
    },
    { id: 'domain', label: '领域模型与契约', icon: Boxes, count: entities.length },
  ];

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--bg)]">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col px-6 py-7 sm:px-10">
        {/* Editorial Top Header + Sub-tabs */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="min-w-0">
            <div className="font-mono text-[10.5px] tracking-widest text-[var(--muted)] uppercase">
              FOUNDATIONS · {project.id}
            </div>
            <h2 className="m-0 mt-1 text-[20px] font-semibold tracking-tight text-[var(--text)]">
              {project.title} · 产品底座
            </h2>
          </div>
          <nav aria-label="产品底座子视图" className="flex items-center gap-1">
            {SUBTABS.map(({ id, label, icon: Icon, count }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--border)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[var(--accent)]' : ''}`} />
                  {label}
                  {count != null && count > 0 && (
                    <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums">{count}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* TAB 1: 产品简报 */}
        {tab === 'brief' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Vision & Edit Toggle */}
            <section className="flex flex-col gap-4 py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    愿景与产品叙事
                  </span>
                  <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                    {concept.status ?? 'draft'}
                  </span>
                </div>
                {editingBrief ? (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="简报状态"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as LifecycleStatus)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="draft">draft</option>
                      <option value="proposed">proposed</option>
                      <option value="approved">approved</option>
                      <option value="archived">archived</option>
                    </select>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setVision(concept.vision);
                        setValueProp(concept.value_proposition);
                        setAudience(concept.audience);
                        setBodyMd(concept.body_md ?? '');
                        setStatus(concept.status ?? 'draft');
                        setPrinciplesText(concept.experience_principles.join('\n'));
                        setAntiGoalsText(concept.anti_goals.join('\n'));
                        setPersonaDrafts(toPersonaDrafts(concept.personas));
                        setEditingBrief(false);
                      }}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      disabled={saveConcept.isPending}
                      onClick={() => void handleSaveBrief()}
                      className="min-h-8 px-3 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      保存简报
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => setEditingBrief(true)}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    编辑简报
                  </Button>
                )}
              </div>

              {editingBrief ? (
                <div className="flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                    核心愿景 (Vision)
                    <input
                      aria-label="核心愿景"
                      value={vision}
                      onChange={(e) => setVision(e.target.value)}
                      placeholder="一句话定义这个产品的长期愿景与气质"
                      className="h-10 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      核心价值主张
                      <input
                        aria-label="核心价值主张"
                        value={valueProp}
                        onChange={(e) => setValueProp(e.target.value)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      目标受众
                      <input
                        aria-label="目标受众"
                        value={audience}
                        onChange={(e) => setAudience(e.target.value)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                    产品简报正文 (Markdown)
                    <textarea
                      aria-label="产品简报正文"
                      rows={8}
                      value={bodyMd}
                      onChange={(e) => setBodyMd(e.target.value)}
                      placeholder="记录产品背景、核心场景、设计哲学与体验边界…"
                      className="resize-y rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 text-[13px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      体验原则（每行一条）
                      <textarea
                        aria-label="体验原则"
                        rows={4}
                        value={principlesText}
                        onChange={(e) => setPrinciplesText(e.target.value)}
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      反目标 / 明确不做（每行一条）
                      <textarea
                        aria-label="反目标"
                        rows={4}
                        value={antiGoalsText}
                        onChange={(e) => setAntiGoalsText(e.target.value)}
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>

                  {/* Editable Personas */}
                  <div className="flex flex-col gap-3 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-medium text-[var(--text-2)]">
                        目标角色 (Personas)
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setPersonaDrafts((prev) => [
                            ...prev,
                            {
                              persona_id: `persona-${Date.now().toString(36)}`,
                              name: '',
                              role: '',
                              context: '',
                              goalsText: '',
                              painPointsText: '',
                            },
                          ])
                        }
                        className="min-h-7 px-2 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        添加角色
                      </Button>
                    </div>
                    {personaDrafts.map((p, idx) => (
                      <div
                        key={p.persona_id}
                        className="flex flex-col gap-2.5 border-l-2 border-[var(--border-strong)] pl-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label={`角色 ${idx + 1} 名称`}
                            value={p.name}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                              )
                            }
                            placeholder="角色名称"
                            className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <input
                            aria-label={`角色 ${idx + 1} 身份`}
                            value={p.role}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)),
                              )
                            }
                            placeholder="身份 / 场景标签"
                            className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <button
                            type="button"
                            aria-label="删除角色"
                            onClick={() => setPersonaDrafts((prev) => prev.filter((_, i) => i !== idx))}
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          aria-label={`角色 ${idx + 1} 情境`}
                          value={p.context}
                          onChange={(e) =>
                            setPersonaDrafts((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, context: e.target.value } : x)),
                            )
                          }
                          placeholder="使用情境描述"
                          className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <textarea
                            aria-label={`角色 ${idx + 1} 目标`}
                            rows={2}
                            value={p.goalsText}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, goalsText: e.target.value } : x)),
                              )
                            }
                            placeholder="核心目标（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)]"
                          />
                          <textarea
                            aria-label={`角色 ${idx + 1} 痛点`}
                            rows={2}
                            value={p.painPointsText}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, painPointsText: e.target.value } : x,
                                ),
                              )
                            }
                            placeholder="核心痛点（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <p className="m-0 text-[18px] leading-snug font-medium tracking-tight text-[var(--text)]">
                    {concept.vision ? (
                      renderInlineMarkdown(concept.vision)
                    ) : (
                      <span className="text-[var(--muted)]">尚未填写核心愿景</span>
                    )}
                  </p>
                  {(concept.value_proposition || concept.audience) && (
                    <div className="flex flex-wrap gap-x-8 gap-y-2 text-[12.5px] text-[var(--text-2)]">
                      {concept.value_proposition && (
                        <div>
                          <span className="mr-2 font-mono text-[10.5px] text-[var(--muted)] uppercase">
                            价值
                          </span>
                          {renderInlineMarkdown(concept.value_proposition)}
                        </div>
                      )}
                      {concept.audience && (
                        <div>
                          <span className="mr-2 font-mono text-[10.5px] text-[var(--muted)] uppercase">
                            受众
                          </span>
                          {renderInlineMarkdown(concept.audience)}
                        </div>
                      )}
                    </div>
                  )}
                  {concept.body_md?.trim() ? (
                    <div className="mt-1 flex max-w-[78ch] flex-col gap-1.5">
                      {renderMarkdownLines(concept.body_md)}
                    </div>
                  ) : (
                    <p className="m-0 text-xs text-[var(--muted)]">
                      尚未撰写产品简报正文，点击右上角「编辑简报」补充。
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Experience Principles & Anti-Goals */}
            {!editingBrief && (concept.experience_principles.length > 0 || concept.anti_goals.length > 0) && (
              <section className="grid grid-cols-1 gap-8 py-6 md:grid-cols-2">
                <div className="flex flex-col gap-3">
                  <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    体验原则 ({concept.experience_principles.length})
                  </h3>
                  {concept.experience_principles.length === 0 ? (
                    <p className="m-0 text-xs text-[var(--muted)]">暂未定义</p>
                  ) : (
                    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {concept.experience_principles.map((item, idx) => (
                        <li
                          key={item}
                          className="flex items-baseline gap-2.5 text-[13px] leading-relaxed text-[var(--text)]"
                        >
                          <span className="font-mono text-[10.5px] text-[var(--accent)] tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span>{renderInlineMarkdown(item)}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <div className="flex flex-col gap-3">
                  <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    反目标 · 明确不做 ({concept.anti_goals.length})
                  </h3>
                  {concept.anti_goals.length === 0 ? (
                    <p className="m-0 text-xs text-[var(--muted)]">暂未定义</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {concept.anti_goals.map((item) => (
                        <li
                          key={item}
                          className="flex items-baseline gap-2.5 text-[13px] leading-relaxed text-[var(--text-2)]"
                        >
                          <span className="font-mono text-[11px] text-[var(--danger)]">×</span>
                          <span>{renderInlineMarkdown(item)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* Personas */}
            {!editingBrief && (
              <section className="flex flex-col gap-4 py-6">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  目标角色 ({concept.personas.length})
                </h3>
                {concept.personas.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">尚未定义用户角色。</p>
                ) : (
                  <div className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
                    {concept.personas.map((p) => (
                      <div
                        key={p.persona_id}
                        className="flex flex-col gap-2 border-l-2 border-[var(--border-strong)] pl-4"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="text-[14px] font-semibold text-[var(--text)]">{p.name}</span>
                          {p.role && <span className="text-[12px] text-[var(--muted)]">{p.role}</span>}
                        </div>
                        {p.context && (
                          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(p.context)}
                          </p>
                        )}
                        {p.goals.length > 0 && (
                          <div className="text-[12px] text-[var(--text-2)]">
                            <span className="mr-1.5 font-mono text-[10px] text-[var(--tone-emerald-text)] uppercase">
                              目标
                            </span>
                            {p.goals.join(' · ')}
                          </div>
                        )}
                        {p.pain_points.length > 0 && (
                          <div className="text-[12px] text-[var(--muted)]">
                            <span className="mr-1.5 font-mono text-[10px] text-[var(--danger)] uppercase">
                              痛点
                            </span>
                            {p.pain_points.join(' · ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 2: 设计系统与 Token */}
        {tab === 'tokens' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Header & 1-click Copy Tokens */}
            <section className="flex flex-wrap items-center justify-between gap-3 py-6">
              <div>
                <div className="text-[15px] font-semibold text-[var(--text)]">
                  {ds?.world_name || '尚未锁定视觉世界观'}
                </div>
                {ds?.notes && <p className="m-0 mt-1 text-[12.5px] text-[var(--text-2)]">{ds.notes}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {project.visual_group && (
                  <>
                    <Button
                      variant="ghost"
                      disabled={exportingFmt === 'css'}
                      onClick={() => void handleExportTokens('css')}
                      className="min-h-8 px-2.5 font-mono text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      复制 CSS
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={exportingFmt === 'w3c-json'}
                      onClick={() => void handleExportTokens('w3c-json')}
                      className="min-h-8 px-2.5 font-mono text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      复制 JSON
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  onClick={() => setWorkbench('visual')}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  视觉工作台
                </Button>
              </div>
            </section>

            {/* Color Swatches */}
            <section className="flex flex-col gap-5 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                色板秩序 ({colors.length})
              </h3>
              {colors.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义 Color Tokens。</p>
              ) : (
                <div className="flex flex-col gap-5">
                  {groupedColors.map((grp) => (
                    <div key={grp.label} className="flex flex-col gap-2">
                      {groupedColors.length > 1 && (
                        <span className="text-[11.5px] font-medium text-[var(--text-2)]">{grp.label}</span>
                      )}
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
                        {grp.items.map(([token, hex]) => {
                          const copied = copiedToken === token;
                          return (
                            <button
                              key={token}
                              type="button"
                              onClick={() => void handleCopyColor(token, hex)}
                              className="group flex cursor-pointer items-center gap-2.5 rounded-lg border border-transparent py-1.5 pr-2 pl-1 text-left transition-colors hover:border-[var(--border)] hover:bg-[var(--panel)]"
                            >
                              <span
                                style={{ backgroundColor: hex }}
                                className="relative flex h-9 w-9 flex-none items-center justify-center rounded-md ring-1 ring-inset ring-black/15"
                              >
                                {copied && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                              </span>
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-[12px] font-medium text-[var(--text)]">
                                  {token}
                                </span>
                                <span className="font-mono text-[10.5px] text-[var(--muted)]">{hex}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Typography Scale (Real-font Aa) */}
            <section className="grid grid-cols-1 gap-8 py-6 lg:grid-cols-12">
              <div className="flex flex-col gap-3 lg:col-span-5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  字体家族 ({fonts.length})
                </h3>
                {fonts.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">未配置字体 Token</p>
                ) : (
                  <div className="flex flex-col divide-y divide-[var(--border)]/60">
                    {fonts.map(([k, val]) => (
                      <div key={k} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            style={{ fontFamily: val }}
                            className="flex h-9 w-9 flex-none items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel)] text-[18px] font-semibold text-[var(--text)]"
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div className="font-mono text-[10.5px] text-[var(--muted)] uppercase">{k}</div>
                            <div
                              style={{ fontFamily: val }}
                              title={val}
                              className="truncate text-[12.5px] text-[var(--text)]"
                            >
                              {val}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`复制字体 ${k}`}
                          onClick={() => void copyToClipboard(val, `已复制字体 ${k}`)}
                          className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--accent)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 lg:col-span-7">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  字阶尺度 ({fontSizes.length})
                </h3>
                {fontSizes.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">未配置字号尺度 Token</p>
                ) : (
                  <div className="flex flex-col divide-y divide-[var(--border)]/60">
                    {fontSizes.map(([scaleKey, sizeVal]) => (
                      <div key={scaleKey} className="flex items-baseline justify-between gap-4 py-2.5">
                        <div className="flex min-w-0 items-baseline gap-3">
                          <span
                            style={{ fontFamily: primaryFontFamily, fontSize: clampPreviewFontSize(sizeVal) }}
                            className="leading-none font-semibold text-[var(--text)]"
                          >
                            Aa
                          </span>
                          <span className="font-mono text-[11.5px] font-medium text-[var(--text-2)]">
                            {scaleKey}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                          {sizeVal}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Spacing / Radii / Motion Tokens */}
            <section className="grid grid-cols-1 gap-8 py-6 md:grid-cols-3">
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  间距 Spacing ({spacing.length})
                </h3>
                {spacing.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">—</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {spacing.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="font-mono text-[var(--text-2)]">{k}</span>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  圆角 Radii ({radii.length})
                </h3>
                {radii.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">—</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {radii.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 text-[12px]">
                        <div className="flex items-center gap-2">
                          <span
                            style={{ borderRadius: v }}
                            className="h-4 w-4 border border-[var(--accent)]/60 bg-[var(--accent-soft)]"
                          />
                          <span className="font-mono text-[var(--text-2)]">{k}</span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  动效与响应 Motion
                </h3>
                <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                  {motionRule || '尚未定义动效节奏与响应式规范。'}
                </p>
              </div>
            </section>

            {/* Product Components Spec */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                产品组件规约 ({project.components.length})
              </h3>
              {project.components.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未登记产品组件规约。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/70">
                  {project.components.map((comp) => (
                    <div key={comp.component_id} className="flex flex-col gap-2.5 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <span className="text-[14px] font-semibold text-[var(--text)]">{comp.name}</span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">
                            {comp.component_id}
                          </span>
                        </div>
                        {comp.used_by_screens.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {comp.used_by_screens.map((sid) => (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => onSelectSlice(sid)}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                              >
                                {screenTitleMap.get(sid) ?? sid}
                                <ArrowUpRight className="h-2.5 w-2.5" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {comp.purpose && (
                        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                          {comp.purpose}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        {comp.states.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-[var(--muted)] uppercase">状态</span>
                            {comp.states.map((st) => (
                              <span
                                key={st}
                                className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                              >
                                {st}
                              </span>
                            ))}
                          </div>
                        )}
                        {comp.region_bindings && comp.region_bindings.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-[var(--muted)] uppercase">
                              区域绑定
                            </span>
                            {comp.region_bindings.map((rb) => (
                              <code
                                key={rb}
                                className="rounded bg-[var(--accent-soft)]/70 px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]"
                              >
                                {rb}
                              </code>
                            ))}
                          </div>
                        )}
                      </div>
                      {comp.props_ts && (
                        <pre className="m-0 max-h-36 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                          {comp.props_ts}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: 领域模型与契约 */}
        {tab === 'domain' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Top Action Bar */}
            <section className="flex flex-wrap items-center justify-between gap-3 py-6">
              <div>
                <div className="text-[15px] font-semibold text-[var(--text)]">
                  领域实体、状态机与 API 契约
                </div>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--muted)]">
                  {entities.length} 实体 · {rules.length} 业务规则 · {journeys.length} 核心旅程
                </p>
              </div>
              <Button
                variant="primary"
                disabled={tsLoading}
                onClick={() => void handleExportTypeScript()}
                className="min-h-8.5 px-3 text-xs"
              >
                <Code2 className="h-3.5 w-3.5" />
                {tsLoading ? '正在生成…' : '导出 TypeScript 契约'}
              </Button>
            </section>

            {/* Inline Copyable TypeScript Contract Box */}
            {tsExport && (
              <section className="flex flex-col gap-2.5 py-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[var(--text)]">
                    {tsExport.filename}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      onClick={() => void copyToClipboard(tsExport.typescript, '已复制 TypeScript 契约')}
                      className="min-h-7.5 px-2.5 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制全部
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="关闭契约预览"
                      onClick={() => setTsExport(null)}
                      className="h-7.5 w-7.5 p-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <pre className="m-0 max-h-[380px] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 font-mono text-[11.5px] leading-relaxed text-[var(--text)] select-all">
                  {tsExport.typescript}
                </pre>
              </section>
            )}

            {/* Entities */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                领域实体 ({entities.length})
              </h3>
              {entities.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未建模领域实体。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/70">
                  {entities.map((ent) => (
                    <div key={ent.entity_id} className="flex flex-col gap-3 py-5 first:pt-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <span className="text-[15px] font-semibold text-[var(--text)]">{ent.name}</span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">{ent.entity_id}</span>
                        </div>
                        {ent.state_machine && ent.state_machine.states.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {ent.state_machine.states.map((st) => {
                              const isInit = st === ent.state_machine?.initial;
                              return (
                                <span
                                  key={st}
                                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                    isInit
                                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                      : 'bg-[var(--panel-2)] text-[var(--text-2)]'
                                  }`}
                                >
                                  {st}
                                  {isInit ? ' · init' : ''}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {ent.summary && (
                        <p className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">
                          {renderInlineMarkdown(ent.summary)}
                        </p>
                      )}

                      {/* Attributes */}
                      {ent.attributes.length > 0 && (
                        <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 border-l-2 border-[var(--border)] pl-3.5 sm:grid-cols-2">
                          {ent.attributes.map((attr) => (
                            <div
                              key={attr.name}
                              className="flex items-baseline justify-between gap-2 text-[12px]"
                            >
                              <span className="font-mono text-[var(--text)]">
                                {attr.name}
                                {attr.required ? '' : '?'}
                              </span>
                              <span className="truncate font-mono text-[11px] text-[var(--muted)]">
                                {attr.type}
                                {attr.note ? ` · ${attr.note}` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Commands (API Contracts) */}
                      {ent.commands && ent.commands.length > 0 && (
                        <div className="flex flex-col gap-1.5 pt-1">
                          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                            API Commands
                          </span>
                          <div className="flex flex-col gap-1">
                            {ent.commands.map((cmd) => (
                              <div
                                key={`${ent.entity_id}-${cmd.name}`}
                                className="flex flex-wrap items-baseline gap-2 text-[12px]"
                              >
                                {cmd.method && (
                                  <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)] uppercase">
                                    {cmd.method}
                                  </span>
                                )}
                                <span className="font-mono font-medium text-[var(--text)]">{cmd.name}</span>
                                {cmd.endpoint && (
                                  <span className="font-mono text-[11px] text-[var(--muted)]">
                                    {cmd.endpoint}
                                  </span>
                                )}
                                {cmd.summary && <span className="text-[var(--text-2)]">— {cmd.summary}</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Business Rules */}
            <section className="flex flex-col gap-3 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                业务规则与不变量 ({rules.length})
              </h3>
              {rules.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义业务规则。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/60">
                  {rules.map((r) => (
                    <div key={r.rule_id} className="flex flex-col gap-1 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            r.severity === 'must'
                              ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                              : 'bg-[var(--panel-2)] text-[var(--text-2)]'
                          }`}
                        >
                          {r.severity}
                        </span>
                        <span className="text-[13px] font-medium text-[var(--text)]">{r.title}</span>
                        <span className="font-mono text-[10.5px] text-[var(--muted)]">{r.scope}</span>
                      </div>
                      {r.rule_md && (
                        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                          {renderInlineMarkdown(r.rule_md)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* User Journeys */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                核心用户旅程 ({journeys.length})
              </h3>
              {journeys.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义用户旅程。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/60">
                  {journeys.map((j) => (
                    <div key={j.journey_id} className="flex flex-col gap-2.5 py-4">
                      <div>
                        <div className="text-[14px] font-semibold text-[var(--text)]">{j.title}</div>
                        {j.goal && <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{j.goal}</div>}
                      </div>
                      {j.steps.length > 0 && (
                        <ol className="m-0 flex list-none flex-col gap-1.5 border-l-2 border-[var(--border)] pl-3.5">
                          {j.steps.map((st, idx) => (
                            <li
                              key={`${j.journey_id}-st-${idx}`}
                              className="flex flex-wrap items-baseline gap-2 text-[12.5px]"
                            >
                              <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectSlice(st.screen_id)}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                              >
                                {screenTitleMap.get(st.screen_id) ?? st.screen_id}
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                              <span className="text-[var(--text)]">{st.action}</span>
                              {st.outcome && <span className="text-[var(--muted)]">→ {st.outcome}</span>}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
