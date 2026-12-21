import { ResourcePickerDrawer } from '@/features/product-workbench/ResourcePickerDrawer';
import { usePatchProductConceptMutation } from '@/shared/api/queries';
import type { MoodboardItem, Persona, ProductProjectSnapshot, ResourceCatalogItem } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import {
  Bookmark,
  Compass,
  Edit3,
  ExternalLink,
  Plus,
  Save,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface PersonaDraft {
  persona_id: string;
  name: string;
  role: string;
  context: string;
  goalsText: string;
  painPointsText: string;
}

function toPersonaDrafts(list: Persona[] | undefined): PersonaDraft[] {
  return (list ?? []).map((p) => ({
    persona_id: p.persona_id,
    name: p.name,
    role: p.role,
    context: p.context,
    goalsText: p.goals.join('；'),
    painPointsText: p.pain_points.join('；'),
  }));
}

function parseSemicolonList(raw: string): string[] {
  return raw
    .split(/[；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface ConceptMoodboardStageProps {
  project: ProductProjectSnapshot;
}

export function ConceptMoodboardStage({ project }: ConceptMoodboardStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const saveConcept = usePatchProductConceptMutation();
  const concept = project.concept;

  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [vision, setVision] = useState(concept.vision);
  const [valueProp, setValueProp] = useState(concept.value_proposition);
  const [audience, setAudience] = useState(concept.audience);
  const [principlesText, setPrinciplesText] = useState(concept.experience_principles.join('\n'));
  const [antiGoalsText, setAntiGoalsText] = useState(concept.anti_goals.join('\n'));
  const [personaDrafts, setPersonaDrafts] = useState<PersonaDraft[]>(() => toPersonaDrafts(concept.personas));

  useEffect(() => {
    if (project.id) {
      setEditing(false);
    }
  }, [project.id]);

  useEffect(() => {
    setVision(concept.vision);
    setValueProp(concept.value_proposition);
    setAudience(concept.audience);
    setPrinciplesText(concept.experience_principles.join('\n'));
    setAntiGoalsText(concept.anti_goals.join('\n'));
    setPersonaDrafts(toPersonaDrafts(concept.personas));
  }, [concept]);

  const selectedMoodboardIds = useMemo(
    () => new Set(concept.moodboard.map((m) => m.resource_id).filter(Boolean)),
    [concept.moodboard],
  );

  const handleSaveNarrative = async () => {
    try {
      const cleanedPersonas: Persona[] = personaDrafts
        .filter((p) => p.name.trim())
        .map((p) => ({
          persona_id: p.persona_id,
          name: p.name.trim(),
          role: p.role.trim(),
          context: p.context.trim(),
          goals: parseSemicolonList(p.goalsText),
          pain_points: parseSemicolonList(p.painPointsText),
        }));
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          ...concept,
          vision: vision.trim(),
          value_proposition: valueProp.trim(),
          audience: audience.trim(),
          experience_principles: principlesText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          anti_goals: antiGoalsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          personas: cleanedPersonas,
        },
      });
      setEditing(false);
      showToast('已保存产品概念与用户画像');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleAddMoodboard = async (item: ResourceCatalogItem, note: string) => {
    const nextItem: MoodboardItem = {
      item_id: `mb-${item.resource_id || Date.now().toString(36)}`,
      provider:
        item.provider === 'references' ||
        item.provider === 'genimages' ||
        item.provider === 'catalog' ||
        item.provider === 'components'
          ? item.provider
          : 'external',
      resource_id: item.resource_id,
      title: item.title,
      url: item.url,
      image_url: item.image_url,
      note,
      tags: item.tags,
    };
    const nextList = [
      ...concept.moodboard.filter((m) => m.resource_id !== item.resource_id || !item.resource_id),
      nextItem,
    ];
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: { ...concept, moodboard: nextList },
      });
      showToast(`已贴入情绪板：${item.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加失败');
    }
  };

  const handleRemoveMoodboard = async (itemId: string) => {
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          ...concept,
          moodboard: concept.moodboard.filter((m) => m.item_id !== itemId),
        },
      });
      showToast('已从情绪板移除');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除失败');
    }
  };

  const addPersona = () => {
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
    ]);
  };

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-7 lg:grid-cols-12">
      {/* Left 7 cols (58%): Narrative & Personas (Why & Who) */}
      <div className="flex flex-col gap-6 lg:col-span-7">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                产品定位与体验原则
              </h2>
            </div>
            {editing ? (
              <div className="flex items-center gap-2">
                <Button variant="ghost" onClick={() => setEditing(false)} className="min-h-8 px-2.5 text-xs">
                  <X className="h-3.5 w-3.5" />
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={saveConcept.isPending}
                  onClick={() => void handleSaveNarrative()}
                  className="min-h-8 px-3 text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  保存
                </Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setEditing(true)} className="min-h-8 px-2.5 text-xs">
                <Edit3 className="h-3.5 w-3.5" />
                编辑概念与画像
              </Button>
            )}
          </div>

          {editing ? (
            <div className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                产品愿景（Vision）
                <textarea
                  name="concept-vision"
                  value={vision}
                  onChange={(e) => setVision(e.target.value)}
                  rows={2}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                核心价值主张（Value Proposition）
                <textarea
                  name="concept-value-prop"
                  value={valueProp}
                  onChange={(e) => setValueProp(e.target.value)}
                  rows={2}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                目标受众（Audience）
                <input
                  name="concept-audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  className="h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  体验原则（每行一条）
                  <textarea
                    name="concept-principles"
                    value={principlesText}
                    onChange={(e) => setPrinciplesText(e.target.value)}
                    rows={3}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  反目标 / 不做什么（每行一条）
                  <textarea
                    name="concept-anti-goals"
                    value={antiGoalsText}
                    onChange={(e) => setAntiGoalsText(e.target.value)}
                    rows={3}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-[15.5px] leading-relaxed font-medium text-[var(--text)]">
                {concept.vision ||
                  project.tagline ||
                  '点击右上角「编辑概念与画像」，写下这个产品为何而存在。'}
              </p>
              {concept.value_proposition && (
                <p className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">
                  {concept.value_proposition}
                </p>
              )}
              {concept.audience && (
                <div className="text-[12px] text-[var(--muted)]">
                  目标受众：<span className="font-medium text-[var(--text-2)]">{concept.audience}</span>
                </div>
              )}

              {(concept.experience_principles.length > 0 || concept.anti_goals.length > 0) && (
                <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-2 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      体验原则
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px] text-[var(--text-2)]">
                      {concept.experience_principles.map((p) => (
                        <li key={p} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--accent)]" />
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {concept.anti_goals.length > 0 && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                        反目标（克制边界）
                      </div>
                      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px] text-[var(--muted)]">
                        {concept.anti_goals.map((a) => (
                          <li key={a} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--border-strong)]" />
                            <span>{a}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Personas */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                典型用户画像 ({concept.personas.length})
              </h2>
            </div>
            {editing && (
              <Button variant="ghost" onClick={addPersona} className="min-h-8 px-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                添加画像
              </Button>
            )}
          </div>

          {editing ? (
            <div className="flex flex-col gap-3">
              {personaDrafts.map((p, idx) => (
                <div
                  key={p.persona_id}
                  className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      aria-label={`画像 ${idx + 1} 姓名`}
                      value={p.name}
                      onChange={(e) =>
                        setPersonaDrafts((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                        )
                      }
                      placeholder="姓名（如：Clara）"
                      className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      aria-label={`画像 ${idx + 1} 角色`}
                      value={p.role}
                      onChange={(e) =>
                        setPersonaDrafts((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)),
                        )
                      }
                      placeholder="角色身份"
                      className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="button"
                      aria-label="删除画像"
                      onClick={() => setPersonaDrafts((prev) => prev.filter((_, i) => i !== idx))}
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    aria-label={`画像 ${idx + 1} 使用场景`}
                    value={p.context}
                    onChange={(e) =>
                      setPersonaDrafts((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, context: e.target.value } : x)),
                      )
                    }
                    placeholder="使用场景与背景"
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    aria-label={`画像 ${idx + 1} 核心诉求`}
                    value={p.goalsText}
                    onChange={(e) =>
                      setPersonaDrafts((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, goalsText: e.target.value } : x)),
                      )
                    }
                    placeholder="核心诉求（分号 ； 分隔）"
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    aria-label={`画像 ${idx + 1} 核心痛点`}
                    value={p.painPointsText}
                    onChange={(e) =>
                      setPersonaDrafts((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, painPointsText: e.target.value } : x)),
                      )
                    }
                    placeholder="核心痛点（分号 ； 分隔）"
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              ))}
            </div>
          ) : concept.personas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
              尚未录入典型用户画像，点击上方「编辑概念与画像」补充。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {concept.personas.map((p) => (
                <div
                  key={p.persona_id}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13.5px] font-semibold text-[var(--text)]">{p.name}</span>
                    {p.role && (
                      <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 text-[10.5px] text-[var(--muted)]">
                        {p.role}
                      </span>
                    )}
                  </div>
                  {p.context && (
                    <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">{p.context}</p>
                  )}
                  {p.goals.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-[var(--border)]/60 pt-2 text-[11.5px] text-[var(--text-2)]">
                      <span className="text-[10.5px] font-semibold text-[var(--muted)]">核心诉求</span>
                      {p.goals.map((g) => (
                        <span key={g}>• {g}</span>
                      ))}
                    </div>
                  )}
                  {p.pain_points.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-[var(--border)]/60 pt-2 text-[11.5px] text-[var(--muted)]">
                      <span className="text-[10.5px] font-semibold text-[var(--danger)]/80">主要痛点</span>
                      {p.pain_points.map((pt) => (
                        <span key={pt}>× {pt}</span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right 5 cols (42%): Visual Moodboard (Cross-Workbench Resource Supply) */}
      <aside className="flex flex-col gap-4 lg:col-span-5">
        <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                视觉情绪板 ({concept.moodboard.length})
              </h2>
            </div>
            <Button variant="primary" onClick={() => setPickerOpen(true)} className="min-h-8 px-3 text-xs">
              <Plus className="h-3.5 w-3.5" />
              从资源库挑选
            </Button>
          </div>
          <p className="m-0 text-[12px] leading-relaxed text-[var(--muted)]">
            从「参考资料库」「美学图谱」或「视觉工作台」挑选网站、标本与图片贴入本产品情绪板，记下真正要借鉴的气质与细节。
          </p>

          {concept.moodboard.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--border)] py-12 text-center">
              <Bookmark className="h-5 w-5 text-[var(--muted)]" />
              <p className="m-0 text-xs text-[var(--muted)]">
                情绪板还是空的，点右上角从跨工作台资源库挑选灵感。
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {concept.moodboard.map((item) => {
                const href = safeHref(item.url);
                const imgSrc = safeImageUrl(item.image_url);
                const host = formatUrlHost(item.url);
                return (
                  <div
                    key={item.item_id}
                    className="group overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 transition-colors hover:border-[var(--border-strong)]"
                  >
                    {imgSrc && (
                      <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--panel-2)]">
                        <SmartImage src={imgSrc} alt={item.title} className="h-full w-full object-cover" />
                      </div>
                    )}
                    <div className="flex flex-col gap-2 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)] uppercase">
                              {item.provider}
                            </span>
                            <span
                              title={item.title}
                              className="truncate text-[13px] font-semibold text-[var(--text)]"
                            >
                              {item.title}
                            </span>
                          </div>
                          {host && (
                            <div className="mt-0.5 font-mono text-[10.5px] text-[var(--muted)]">{host}</div>
                          )}
                        </div>
                        <div className="flex flex-none items-center gap-1">
                          {href && (
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`打开 ${item.title}`}
                              className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--accent)]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            aria-label={`移除 ${item.title}`}
                            onClick={() => void handleRemoveMoodboard(item.item_id)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {item.note && (
                        <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">{item.note}</p>
                      )}
                      {item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {item.tags.map((t) => (
                            <span
                              key={t}
                              className="rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>

      <ResourcePickerDrawer
        open={pickerOpen}
        title={`为「${project.title}」情绪板挑选灵感`}
        defaultProvider="references"
        selectedIds={selectedMoodboardIds}
        onClose={() => setPickerOpen(false)}
        onPick={handleAddMoodboard}
      />
    </div>
  );
}
