import { useUploadReferenceMutation } from '@/shared/api/agentQueries';
import { apiFetch, copyToClipboard } from '@/shared/api/client';
import {
  queryKeys,
  useCatalogRecipesQuery,
  useCreateProductComponentMutation,
  useDeleteExternalReferenceMutation,
  useDesignBundlesQuery,
  useExternalReferencesQuery,
  usePatchProductComponentMutation,
  usePatchProductConceptMutation,
  useProductProjectQuery,
  useProductProjectsQuery,
} from '@/shared/api/queries';
import type {
  ComponentSpec,
  ExternalReference,
  ExternalReferenceKind,
  MoodboardItem,
  OverviewResponse,
} from '@/shared/api/types';
import { buildLibraryPath, isLibraryTab } from '@/shared/routing/routes';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { LiveComponentSandbox } from '@/shared/ui/LiveComponentSandbox';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  Code2,
  Component,
  Copy,
  Crop,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MapPin,
  Pin,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

type LibraryTab = 'references' | 'components';
type LibraryScope = 'product' | 'all';
type PatternType = 'visual' | 'flow' | 'component' | 'copy';
type PatternFilter = '' | PatternType;

interface ReferenceAnnotation {
  id: string;
  bbox: [number, number, number, number];
  label: string;
  takeaway: string;
}

interface RichExternalReference extends ExternalReference {
  pattern_type?: PatternType;
  annotations?: ReferenceAnnotation[];
}

interface RichComponentSpec extends ComponentSpec {
  status?: string;
  props_ts?: string;
  a11y_rules?: string[];
  visual_crop_url?: string;
  region_bindings?: string[];
  code_snippet?: string;
}

export interface LibraryWorkbenchViewProps {
  overview?: OverviewResponse;
  activeProductId?: string;
  activeProductTitle?: string;
}

const REFERENCE_ASSET_PREFIX = '/api/references/assets/';

const PATTERN_FILTER_OPTIONS: ReadonlyArray<readonly [PatternFilter, string]> = [
  ['', '全部'],
  ['visual', '视觉气质 visual'],
  ['flow', '交互流 flow'],
  ['component', '组件模式 component'],
  ['copy', '文案 copy'],
];

const PATTERN_TYPE_LABELS: Record<string, string> = {
  visual: '视觉气质',
  flow: '交互流',
  component: '组件模式',
  copy: '文案',
};

function patternTypeLabel(patternType?: string): string {
  if (!patternType) return '视觉气质';
  return PATTERN_TYPE_LABELS[patternType] ?? patternType;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function formatPct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function resolveReferenceImageUrl(raw?: string | null, cacheBust?: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const base = trimmed.startsWith(REFERENCE_ASSET_PREFIX) ? trimmed : safeImageUrl(trimmed);
  if (!base) return null;
  if (!cacheBust) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}t=${cacheBust}`;
}

function kindLabel(kind: string): string {
  if (kind === 'image') return '参考图片';
  if (kind === 'snippet') return '交互切片';
  return '参考网站';
}

function statusBadgeStyle(status?: string): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'approved' || s === 'verified' || s === 'locked') {
    return 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]';
  }
  if (s === 'review' || s === 'in_review') {
    return 'bg-[var(--accent-soft)] text-[var(--accent)]';
  }
  return 'bg-[var(--panel-2)] text-[var(--muted)]';
}

export function LibraryWorkbenchView({
  overview,
  activeProductId,
  activeProductTitle,
}: LibraryWorkbenchViewProps) {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const navigate = useNavigate();
  const { tab: tabParam } = useParams<{ tab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab: LibraryTab = isLibraryTab(tabParam) ? tabParam : 'references';
  const urlProduct = searchParams.get('product') || '';
  const effectiveActiveProductId = urlProduct || activeProductId || '';
  const scopeParam = searchParams.get('scope');
  const scope: LibraryScope =
    scopeParam === 'all' || scopeParam === 'product'
      ? scopeParam
      : effectiveActiveProductId
        ? 'product'
        : 'all';
  const kindFilter = searchParams.get('kind') ?? '';
  const rawPattern = searchParams.get('pattern') ?? '';
  const patternFilter: PatternFilter =
    rawPattern === 'visual' || rawPattern === 'flow' || rawPattern === 'component' || rawPattern === 'copy'
      ? rawPattern
      : '';

  const setTab = (nextTab: LibraryTab) => {
    navigate(
      buildLibraryPath(nextTab, {
        product: effectiveActiveProductId || undefined,
        scope,
        pattern: nextTab === 'references' ? patternFilter || undefined : undefined,
        kind: nextTab === 'references' ? kindFilter || undefined : undefined,
      }),
    );
  };

  const updateFilterParams = (updates: Record<string, string | null>) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(updates)) {
          if (v == null || v === '') next.delete(k);
          else next.set(k, v);
        }
        return next;
      },
      { replace: true },
    );
  };

  const setScope = (nextScope: LibraryScope) => updateFilterParams({ scope: nextScope });
  const setKindFilter = (nextKind: string) => updateFilterParams({ kind: nextKind || null });
  const setPatternFilter = (nextPattern: PatternFilter) =>
    updateFilterParams({ pattern: nextPattern || null });

  const [linkCopied, setLinkCopied] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ExternalReferenceKind>('website');
  const [patternType, setPatternType] = useState<PatternType>('visual');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [autoCapture, setAutoCapture] = useState(true);
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [bindGroup, setBindGroup] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [capturingIds, setCapturingIds] = useState<Record<string, boolean>>({});
  const [captureBust, setCaptureBust] = useState<Record<string, number>>({});

  // Pinboard Crop & Annotation Studio modal state
  const [annotatingRef, setAnnotatingRef] = useState<RichExternalReference | null>(null);
  const [draftBbox, setDraftBbox] = useState<[number, number, number, number] | null>(null);
  const [dragOrigin, setDragOrigin] = useState<{ x: number; y: number } | null>(null);
  const [annLabel, setAnnLabel] = useState('');
  const [annTakeaway, setAnnTakeaway] = useState('');
  const [pinTargetScreenId, setPinTargetScreenId] = useState('');
  const [hoveredAnnId, setHoveredAnnId] = useState<string | null>(null);
  const [isSubmittingAnn, setIsSubmittingAnn] = useState<'annotate' | 'crop' | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // ComponentSpec create & live preview state
  const [showAddCompForm, setShowAddCompForm] = useState(false);
  const [compName, setCompName] = useState('');
  const [compPurpose, setCompPurpose] = useState('');
  const [compStatesInput, setCompStatesInput] = useState('default, hover, active, disabled');
  const [compPropsTs, setCompPropsTs] = useState('');
  const [savingCompId, setSavingCompId] = useState<string | null>(null);
  const [pinningRefId, setPinningRefId] = useState<string | null>(null);
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const uploadRefMutation = useUploadReferenceMutation();

  const { data: designBundles } = useDesignBundlesQuery();
  const { data: productsData } = useProductProjectsQuery();

  const resolvedProductId = useMemo(() => {
    if (effectiveActiveProductId) return effectiveActiveProductId;
    return productsData?.products?.[0]?.id ?? null;
  }, [effectiveActiveProductId, productsData]);

  const { data: productSnapshot, isLoading: isProductLoading } = useProductProjectQuery(resolvedProductId);

  const effectiveProductTitle =
    activeProductTitle ||
    productSnapshot?.title ||
    productsData?.products?.find((p) => p.id === resolvedProductId)?.title ||
    resolvedProductId ||
    '当前产品';

  const productVisualGroup = productSnapshot?.visual_group?.trim() || '';

  const refsQuery = useExternalReferencesQuery(
    {
      kind: kindFilter || undefined,
      group: scope === 'product' && productVisualGroup ? productVisualGroup : undefined,
    },
    tab === 'references',
  );
  const recipesQuery = useCatalogRecipesQuery(undefined, true);
  const deleteRef = useDeleteExternalReferenceMutation();
  const createComponent = useCreateProductComponentMutation();
  const patchComponent = usePatchProductComponentMutation();
  const patchConcept = usePatchProductConceptMutation();

  const groupNames = useMemo(() => {
    const set = new Set<string>();
    if (productVisualGroup) set.add(productVisualGroup);
    for (const b of designBundles?.groups ?? []) {
      if (b.group) set.add(b.group);
    }
    for (const g of overview?.groups ?? []) {
      if (g.name) set.add(g.name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [designBundles, overview, productVisualGroup]);

  const allScopedReferences = useMemo<RichExternalReference[]>(() => {
    const list = (refsQuery.data?.references ?? []) as RichExternalReference[];
    if (scope !== 'product' || !resolvedProductId || productVisualGroup) {
      return list;
    }
    return list.filter((r) => r.product_groups.includes(resolvedProductId) || r.product_groups.length === 0);
  }, [refsQuery.data, scope, resolvedProductId, productVisualGroup]);

  const references = useMemo<RichExternalReference[]>(() => {
    if (!patternFilter) return allScopedReferences;
    return allScopedReferences.filter((r) => (r.pattern_type || 'visual') === patternFilter);
  }, [allScopedReferences, patternFilter]);

  const activeAnnotatingRef = useMemo<RichExternalReference | null>(() => {
    if (!annotatingRef) return null;
    return allScopedReferences.find((r) => r.ref_id === annotatingRef.ref_id) ?? annotatingRef;
  }, [allScopedReferences, annotatingRef]);

  useEffect(() => {
    if (!annotatingRef) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAnnotatingRef(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [annotatingRef]);

  const productComponents = useMemo<RichComponentSpec[]>(() => {
    const raw = productSnapshot?.components ?? [];
    return raw as RichComponentSpec[];
  }, [productSnapshot]);

  const styleRecipes = useMemo(() => {
    const all = recipesQuery.data?.recipes ?? [];
    if (scope !== 'product' || !productSnapshot) return all;
    const productRecipeIds = new Set<string>();
    for (const r of productSnapshot.recipes ?? []) {
      if (r.id) productRecipeIds.add(r.id);
    }
    for (const c of productComponents) {
      if (c.recipe_id) productRecipeIds.add(c.recipe_id);
    }
    if (productRecipeIds.size === 0) return all;
    const scoped = all.filter((r) => productRecipeIds.has(r.id));
    return scoped.length > 0 ? scoped : all;
  }, [recipesQuery.data, scope, productSnapshot, productComponents]);

  const handleOpenAddForm = () => {
    setShowAddForm((prev) => {
      const next = !prev;
      if (next && !bindGroup && scope === 'product' && productVisualGroup) {
        setBindGroup(productVisualGroup);
      }
      return next;
    });
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!url.trim() && !imageUrl.trim())) {
      showToast('请填写标题，并至少提供参考网址或图片地址');
      return;
    }
    setIsCreating(true);
    try {
      const shouldAutoCapture = autoCapture && Boolean(url.trim()) && !imageUrl.trim();
      const saved = await apiFetch<ExternalReference>('/api/references', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          kind,
          pattern_type: patternType,
          url: url.trim(),
          image_url: imageUrl.trim(),
          auto_capture: shouldAutoCapture,
          notes: notes.trim(),
          tags: tagsInput
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          product_groups: bindGroup ? [bindGroup] : [],
        }),
      });
      await qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      if (saved.image_url) {
        setCaptureBust((prev) => ({ ...prev, [saved.ref_id]: Date.now() }));
      }
      setTitle('');
      setPatternType('visual');
      setUrl('');
      setImageUrl('');
      setNotes('');
      setTagsInput('');
      setShowAddForm(false);
      showToast(
        shouldAutoCapture && saved.image_url ? '已收录参考并自动抓取网页截屏' : '已加入外部参考资料库',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCapture = async (ref: ExternalReference) => {
    if (!ref.url) {
      showToast('该参考未配置网页地址，无法截屏');
      return;
    }
    setCapturingIds((prev) => ({ ...prev, [ref.ref_id]: true }));
    try {
      const res = await apiFetch<ExternalReference & { captured?: boolean }>(
        `/api/references/${encodeURIComponent(ref.ref_id)}/capture`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setCaptureBust((prev) => ({ ...prev, [ref.ref_id]: Date.now() }));
      await qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      if (res.captured === false) {
        showToast('未能抓取新截屏（目标站点可能拦截或超时），保留原有状态');
      } else {
        showToast(`已更新参考截屏：${ref.title}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重新截屏失败');
    } finally {
      setCapturingIds((prev) => ({ ...prev, [ref.ref_id]: false }));
    }
  };

  const handleUploadImageFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith('image/')) {
        showToast('仅支持 PNG / JPEG / WebP 图片上传');
        return;
      }
      const reader = new FileReader();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      try {
        const saved = await uploadRefMutation.mutateAsync({
          image_base64: dataUrl,
          filename: file.name || `paste-${Date.now()}.png`,
          title: file.name
            ? file.name.replace(/\.[^.]+$/, '')
            : `剪贴板灵感 ${new Date().toLocaleTimeString()}`,
          group: productVisualGroup || '',
          pattern_type: patternFilter || 'visual',
          pin_to_product_id: resolvedProductId || undefined,
        });
        if (saved.image_url) {
          setCaptureBust((prev) => ({ ...prev, [saved.ref_id]: Date.now() }));
        }
        showToast(`已上传灵感图：${saved.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '上传灵感图失败');
      }
    },
    [patternFilter, productVisualGroup, resolvedProductId, showToast, uploadRefMutation],
  );

  useEffect(() => {
    if (tab !== 'references') return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleUploadImageFile(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [tab, handleUploadImageFile]);

  const handleDelete = async (refId: string, refTitle: string) => {
    try {
      await deleteRef.mutateAsync(refId);
      showToast(`已移除参考：${refTitle}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除参考失败');
    }
  };

  const handleOpenAnnotator = (ref: RichExternalReference) => {
    setAnnotatingRef(ref);
    setDraftBbox(null);
    setDragOrigin(null);
    setAnnLabel('');
    setAnnTakeaway('');
    setHoveredAnnId(null);
  };

  const handleCloseAnnotator = () => {
    if (isSubmittingAnn) return;
    setAnnotatingRef(null);
    setDraftBbox(null);
    setDragOrigin(null);
    setHoveredAnnId(null);
  };

  const getNormalizedPoint = (e: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clamp01((e.clientX - rect.left) / rect.width),
      y: clamp01((e.clientY - rect.top) / rect.height),
    };
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isSubmittingAnn) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragOrigin(pt);
    setDraftBbox([round4(pt.x), round4(pt.y), 0, 0]);
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOrigin) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    const x = Math.min(dragOrigin.x, pt.x);
    const y = Math.min(dragOrigin.y, pt.y);
    const w = Math.abs(pt.x - dragOrigin.x);
    const h = Math.abs(pt.y - dragOrigin.y);
    setDraftBbox([round4(x), round4(y), round4(w), round4(h)]);
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOrigin) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pt = getNormalizedPoint(e);
    setDragOrigin(null);
    if (!pt) return;
    const x = Math.min(dragOrigin.x, pt.x);
    const y = Math.min(dragOrigin.y, pt.y);
    const w = Math.abs(pt.x - dragOrigin.x);
    const h = Math.abs(pt.y - dragOrigin.y);
    if (w < 0.015 || h < 0.015) {
      setDraftBbox(null);
      return;
    }
    setDraftBbox([round4(x), round4(y), round4(w), round4(h)]);
  };

  const handleSaveAnnotation = async () => {
    if (!activeAnnotatingRef || !draftBbox || draftBbox[2] < 0.015 || draftBbox[3] < 0.015) {
      showToast('请先在参考图上拖拽框选需要钉注的区域');
      return;
    }
    const label = annLabel.trim();
    if (!label) {
      showToast('请填写标注名称');
      return;
    }
    const existing = activeAnnotatingRef.annotations ?? [];
    const nextAnn: ReferenceAnnotation = {
      id: `ann-${Date.now().toString(36)}`,
      bbox: draftBbox,
      label,
      takeaway: annTakeaway.trim(),
    };
    const nextAnnotations = [...existing, nextAnn];
    setIsSubmittingAnn('annotate');
    try {
      const res = await fetch(`/api/references/${encodeURIComponent(activeAnnotatingRef.ref_id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ annotations: nextAnnotations }),
      });
      const data = (await res.json().catch(() => ({}))) as RichExternalReference & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `保存钉注失败 (HTTP ${res.status})`);
      }
      setAnnotatingRef((prev) =>
        prev ? { ...prev, ...data, annotations: data.annotations ?? nextAnnotations } : prev,
      );
      await qc.invalidateQueries({ queryKey: ['references'] });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      setDraftBbox(null);
      setAnnLabel('');
      setAnnTakeaway('');
      showToast(`已保存局部钉注：${label}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存局部钉注失败');
    } finally {
      setIsSubmittingAnn(null);
    }
  };

  const handleCropPattern = async () => {
    if (!activeAnnotatingRef || !draftBbox || draftBbox[2] < 0.015 || draftBbox[3] < 0.015) {
      showToast('请先在参考图上拖拽框选需要裁切的局部区域');
      return;
    }
    const label = annLabel.trim();
    if (!label) {
      showToast('请填写标注名称作为新切片标题');
      return;
    }
    setIsSubmittingAnn('crop');
    const shouldPinToProduct = Boolean(productSnapshot?.id) && pinTargetScreenId !== '__none__';
    const targetScreenId = shouldPinToProduct && pinTargetScreenId ? pinTargetScreenId : undefined;
    try {
      const res = await fetch(`/api/references/${encodeURIComponent(activeAnnotatingRef.ref_id)}/crop`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bbox: draftBbox,
          label,
          takeaway: annTakeaway.trim(),
          save_as_new: true,
          ...(shouldPinToProduct && productSnapshot?.id
            ? {
                pin_to_product_id: productSnapshot.id,
                ...(targetScreenId ? { pin_to_screen_id: targetScreenId } : {}),
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        cropped_reference?: RichExternalReference;
        reference?: RichExternalReference;
        title?: string;
        ref_id?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || `裁切切片失败 (HTTP ${res.status})`);
      }
      const created = data.cropped_reference ?? data.reference;
      const createdTitle = created?.title || data.title || label;
      if (created?.ref_id) {
        setCaptureBust((prev) => ({ ...prev, [created.ref_id]: Date.now() }));
      }
      await qc.invalidateQueries({ queryKey: ['references'] });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      if (shouldPinToProduct && productSnapshot?.id) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: queryKeys.product(productSnapshot.id) }),
          qc.invalidateQueries({ queryKey: ['product-project', productSnapshot.id] }),
          qc.invalidateQueries({ queryKey: queryKeys.productsAll }),
        ]);
      }
      setDraftBbox(null);
      setAnnLabel('');
      setAnnTakeaway('');
      showToast(
        shouldPinToProduct
          ? `已裁切并钉入产品切片 Pinboard：${createdTitle}`
          : `已裁切为独立模式切片：${createdTitle}`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '裁切独立模式切片失败');
    } finally {
      setIsSubmittingAnn(null);
    }
  };

  const handlePinRefToProduct = async (ref: RichExternalReference) => {
    if (!productSnapshot) return;
    const existing = productSnapshot.concept?.moodboard ?? [];
    if (existing.some((item) => item.resource_id === ref.ref_id && item.provider === 'references')) {
      showToast(`「${ref.title}」已在 ${productSnapshot.title} 的 Pinboard 中`);
      return;
    }
    const newItem: MoodboardItem = {
      item_id: `mb-ref-${Date.now().toString(36)}`,
      provider: 'references',
      resource_id: ref.ref_id,
      title: ref.title,
      url: ref.url || '',
      image_url: ref.image_url || '',
      note: ref.notes || '',
      tags: Array.from(new Set([...(ref.tags ?? []), ...(ref.pattern_type ? [ref.pattern_type] : [])])),
    };
    setPinningRefId(ref.ref_id);
    try {
      await patchConcept.mutateAsync({
        projectId: productSnapshot.id,
        payload: { moodboard: [...existing, newItem] },
      });
      showToast(`已钉入 ${productSnapshot.title} 切片 Pinboard：${ref.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '钉入切片失败');
    } finally {
      setPinningRefId(null);
    }
  };

  const handleCreateComponent = async (e: FormEvent) => {
    e.preventDefault();
    if (!resolvedProductId) {
      showToast('请先选择一个产品项目');
      return;
    }
    const name = compName.trim();
    if (!name) {
      showToast('请填写组件名称');
      return;
    }
    const states = compStatesInput
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await createComponent.mutateAsync({
        projectId: resolvedProductId,
        payload: {
          name,
          purpose: compPurpose.trim(),
          states: states.length > 0 ? states : ['default'],
          props_ts: compPropsTs.trim() || undefined,
        },
      });
      setCompName('');
      setCompPurpose('');
      setCompStatesInput('default, hover, active, disabled');
      setCompPropsTs('');
      setShowAddCompForm(false);
      showToast(`已新建组件规约：${name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建组件规约失败');
    }
  };

  const handleSaveComponentPreviewHtml = async (comp: RichComponentSpec, html: string) => {
    if (!resolvedProductId) return;
    setSavingCompId(comp.component_id);
    try {
      await patchComponent.mutateAsync({
        projectId: resolvedProductId,
        componentId: comp.component_id,
        payload: { preview_html: html },
      });
      showToast(`已保存活体组件 HTML：${comp.name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存活体组件 HTML 失败');
    } finally {
      setSavingCompId(null);
    }
  };

  const componentsCount = productComponents.length + styleRecipes.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-3.5 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-[16px] font-bold tracking-tight text-[var(--text)]">
              视觉参考墙与组件规约库
            </h1>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              真实网页截屏参考墙、产品一等组件规约（Props / 状态 / 区域绑定）与跨产品风格配方。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {resolvedProductId && (
              <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                <button
                  type="button"
                  onClick={() => setScope('product')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    scope === 'product'
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  <span className="max-w-[140px] truncate">当前产品 · {effectiveProductTitle}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    scope === 'all'
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  全部资料库
                </button>
              </div>
            )}

            <div className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
              <button
                type="button"
                onClick={() => setTab('references')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium ${
                  tab === 'references'
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                视觉参考墙{refsQuery.data ? ` (${references.length})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setTab('components')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium ${
                  tab === 'components'
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Component className="h-3.5 w-3.5" />
                组件规约 ({componentsCount})
              </button>
            </div>

            {tab === 'references' && (
              <Button variant="primary" onClick={handleOpenAddForm} className="min-h-8 px-3 text-xs">
                <Plus className="h-3.5 w-3.5" />
                收录参考
              </Button>
            )}
            <Button
              variant="ghost"
              aria-label="复制当前页面链接"
              title="复制当前页面链接"
              onClick={() => {
                void copyToClipboard(window.location.href, '已复制当前页面链接');
                setLinkCopied(true);
                window.setTimeout(() => setLinkCopied(false), 1400);
              }}
              className="h-8 w-8 p-0"
            >
              {linkCopied ? (
                <Check className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
              ) : (
                <Link2 className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5">
          {tab === 'references' ? (
            <>
              {showAddForm && (
                <form
                  onSubmit={(e) => void handleCreate(e)}
                  className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--accent-border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] md:grid-cols-2"
                >
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="参考名称（如：A24 Film Archive 暗房排版）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label="参考类型"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as ExternalReferenceKind)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)]"
                    >
                      <option value="website">参考网站</option>
                      <option value="image">参考图片</option>
                      <option value="snippet">交互切片</option>
                    </select>
                    <select
                      aria-label="模式分类"
                      value={patternType}
                      onChange={(e) => setPatternType(e.target.value as PatternType)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)]"
                    >
                      <option value="visual">视觉气质 visual</option>
                      <option value="flow">交互流 flow</option>
                      <option value="component">组件模式 component</option>
                      <option value="copy">文案 copy</option>
                    </select>
                    <select
                      aria-label="绑定产品"
                      value={bindGroup}
                      onChange={(e) => setBindGroup(e.target.value)}
                      className="h-9 min-w-[140px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)]"
                    >
                      <option value="">暂不绑定产品</option>
                      {groupNames.map((g) => (
                        <option key={g} value={g}>
                          绑定产品：{g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="参考网址 https://..."
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="可选：手动指定预览图地址（留空则自动截屏）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="标签（逗号分隔，如：cinema, typography, editorial）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                  />
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="拆解笔记：值得借鉴的排版、交互或氛围细节…"
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-2)] select-none">
                      <input
                        type="checkbox"
                        checked={autoCapture}
                        onChange={(e) => setAutoCapture(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <Camera className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>自动抓取网页截屏（1440×900 落盘本地资产）</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="min-h-8 px-3 text-xs"
                      >
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        type="submit"
                        disabled={isCreating}
                        className="min-h-8 px-3.5 text-xs"
                      >
                        {isCreating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            保存并抓取中…
                          </>
                        ) : (
                          '保存到参考库'
                        )}
                      </Button>
                    </div>
                  </div>
                </form>
              )}

              {/* Clipboard Paste / Drag-and-Drop Local Image Upload */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverUpload(true);
                }}
                onDragLeave={() => setDragOverUpload(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverUpload(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleUploadImageFile(file);
                }}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-2.5 text-[12px] transition-colors ${
                  dragOverUpload
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60 text-[var(--accent)]'
                    : 'border-[var(--border-strong)] bg-[var(--panel)]/70 text-[var(--text-2)]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <Upload className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>
                    支持 <strong>Ctrl+V / ⌘V 直接粘贴截图</strong> 或拖拽本地 PNG / JPG / WebP
                    到此处入库并立即框选裁切
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={uploadInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadImageFile(file);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    variant="ghost"
                    type="button"
                    disabled={uploadRefMutation.isPending}
                    onClick={() => uploadInputRef.current?.click()}
                    className="min-h-7.5 border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11.5px]"
                  >
                    {uploadRefMutation.isPending ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        上传中…
                      </>
                    ) : (
                      '选择本地图片'
                    )}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {PATTERN_FILTER_OPTIONS.map(([v, label]) => (
                      <button
                        key={v || 'all-pattern'}
                        type="button"
                        onClick={() => setPatternFilter(v)}
                        className={`cursor-pointer rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${
                          patternFilter === v
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="font-mono text-[11px] text-[var(--muted)]">
                    {scope === 'product' && productVisualGroup
                      ? `过滤组：${productVisualGroup} · ${references.length} 条参考`
                      : `共 ${references.length} 条视觉参考`}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-[var(--muted)]">来源类型：</span>
                  {(
                    [
                      ['', '全部类型'],
                      ['website', '参考网站'],
                      ['image', '参考图片'],
                      ['snippet', '交互切片'],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v || 'all-kind'}
                      type="button"
                      onClick={() => setKindFilter(v)}
                      className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        kindFilter === v
                          ? 'border-[var(--accent-border)] bg-[var(--panel-2)] text-[var(--accent)]'
                          : 'border-transparent bg-transparent text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {references.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)]/60 py-14 text-center">
                  <Bookmark className="h-6 w-6 text-[var(--muted)]" />
                  <p className="m-0 text-[13px] font-medium text-[var(--text-2)]">
                    当前筛选条件下暂无外部参考
                  </p>
                  <p className="m-0 text-[11.5px] text-[var(--muted)]">
                    点击右上角「收录参考」添加网站并自动抓取 1440×900 真实截屏，或切换「全部资料库」。
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {references.map((ref) => {
                    const href = safeHref(ref.url);
                    const imgSrc = resolveReferenceImageUrl(ref.image_url, captureBust[ref.ref_id]);
                    const host = formatUrlHost(ref.url);
                    const isCapturing = Boolean(capturingIds[ref.ref_id]);
                    const refAnnotations = ref.annotations ?? [];
                    const refPatternLabel = patternTypeLabel(ref.pattern_type);
                    return (
                      <article
                        key={ref.ref_id}
                        className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent-border)]"
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--panel-2)]">
                          {imgSrc ? (
                            <SmartImage
                              src={imgSrc}
                              alt={ref.title}
                              className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-[var(--muted)]">
                              <ImageIcon className="h-6 w-6 opacity-50" />
                              <span className="text-[11.5px]">尚未抓取视觉截屏</span>
                            </div>
                          )}

                          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                            {host ? (
                              <span className="inline-flex max-w-[55%] items-center gap-1 truncate rounded-full border border-white/15 bg-black/70 px-2.5 py-0.5 font-mono text-[10.5px] text-white backdrop-blur-sm">
                                <Globe className="h-3 w-3 flex-none opacity-80" />
                                <span className="truncate">{host}</span>
                              </span>
                            ) : (
                              <span />
                            )}
                            <div className="flex items-center gap-1">
                              <span className="rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-sm">
                                {refPatternLabel}
                              </span>
                              <span className="rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/80 backdrop-blur-sm">
                                {kindLabel(ref.kind)}
                              </span>
                            </div>
                          </div>

                          {refAnnotations.length > 0 && (
                            <div className="pointer-events-none absolute right-2.5 bottom-2.5">
                              <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-black/75 px-2.5 py-0.5 text-[10.5px] font-medium text-amber-200 backdrop-blur-sm">
                                <Pin className="h-3 w-3" />
                                {refAnnotations.length} 处局部钉注
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                          <div className="flex flex-col gap-2">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="m-0 line-clamp-2 text-[14px] leading-snug font-semibold text-[var(--text)]">
                                {ref.title}
                              </h3>
                              <div className="flex flex-none items-center gap-1">
                                {productSnapshot && (
                                  <button
                                    type="button"
                                    disabled={pinningRefId === ref.ref_id}
                                    onClick={() => void handlePinRefToProduct(ref)}
                                    title={`钉入「${productSnapshot.title}」切片 Pinboard`}
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:cursor-wait disabled:opacity-60"
                                  >
                                    {pinningRefId === ref.ref_id ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Pin className="h-3 w-3" />
                                    )}
                                    钉入切片
                                  </button>
                                )}
                                {imgSrc && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenAnnotator(ref)}
                                    title="在截图上框选局部切片或添加钉注"
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 text-[11px] font-medium text-[var(--accent)] transition-colors hover:brightness-95"
                                  >
                                    <Crop className="h-3 w-3" />
                                    框选切片 / 钉注
                                  </button>
                                )}
                                {href && (
                                  <button
                                    type="button"
                                    disabled={isCapturing}
                                    onClick={() => void handleCapture(ref)}
                                    title="重新抓取 1440×900 网页截屏"
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:cursor-wait disabled:opacity-60"
                                  >
                                    {isCapturing ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Camera className="h-3 w-3" />
                                    )}
                                    重新截屏
                                  </button>
                                )}
                                {href && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`访问 ${ref.title}`}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--accent)]"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  aria-label={`删除 ${ref.title}`}
                                  onClick={() => void handleDelete(ref.ref_id, ref.title)}
                                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {ref.notes && (
                              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                                {ref.notes}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                            <div className="flex flex-wrap gap-1">
                              {ref.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)]"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                            {ref.product_groups.length > 0 && (
                              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                                {ref.product_groups.join(', ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-7">
              {/* First-Class Product Component Spec Registry */}
              <section className="flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Component className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="m-0 text-[14.5px] font-bold text-[var(--text)]">
                      产品一等组件规约
                      {productSnapshot ? ` · ${productSnapshot.title}` : ''}
                    </h2>
                    <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
                      {productComponents.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11.5px] text-[var(--muted)]">
                      可直接交付编码 Agent 的组件契约（Props / 状态机 / 活体沙盒 / A11y）
                    </span>
                    {resolvedProductId && (
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => setShowAddCompForm((prev) => !prev)}
                        className="min-h-8 px-3 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        新建组件规约
                      </Button>
                    )}
                  </div>
                </div>

                {showAddCompForm && resolvedProductId && (
                  <form
                    onSubmit={(e) => void handleCreateComponent(e)}
                    className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--accent-border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] md:grid-cols-2"
                  >
                    <input
                      type="text"
                      required
                      value={compName}
                      onChange={(e) => setCompName(e.target.value)}
                      placeholder="组件名称（如：AudioPlayerBar / FilterPillGroup）"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      type="text"
                      value={compStatesInput}
                      onChange={(e) => setCompStatesInput(e.target.value)}
                      placeholder="状态列表（逗号分隔，如：default, playing, hover, disabled）"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      type="text"
                      value={compPurpose}
                      onChange={(e) => setCompPurpose(e.target.value)}
                      placeholder="组件职责与使用场景描述…"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                    />
                    <textarea
                      rows={3}
                      value={compPropsTs}
                      onChange={(e) => setCompPropsTs(e.target.value)}
                      spellCheck={false}
                      placeholder="可选：TypeScript Props 接口定义（如：interface Props { active: boolean; onToggle: () => void; }）"
                      className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 font-mono text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                    />
                    <div className="flex items-center justify-end gap-2 md:col-span-2">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => setShowAddCompForm(false)}
                        className="min-h-8 px-3 text-xs"
                      >
                        取消
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        disabled={createComponent.isPending}
                        className="min-h-8 px-3.5 text-xs"
                      >
                        {createComponent.isPending ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            创建中…
                          </>
                        ) : (
                          '创建组件规约'
                        )}
                      </Button>
                    </div>
                  </form>
                )}

                {isProductLoading ? (
                  <div className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 text-[12.5px] text-[var(--muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在加载产品组件规约…
                  </div>
                ) : productComponents.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)]/60 p-8 text-center text-[12.5px] text-[var(--muted)]">
                    当前产品尚未定义组件规约（ComponentSpec）。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {productComponents.map((comp) => {
                      const cropSrc = resolveReferenceImageUrl(comp.visual_crop_url);
                      const regionBindings = comp.region_bindings ?? [];
                      const a11yRules = comp.a11y_rules ?? [];
                      return (
                        <article
                          key={comp.component_id}
                          className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="m-0 text-[15px] font-bold text-[var(--text)]">{comp.name}</h3>
                                <span className="rounded-md bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                                  {comp.component_id}
                                </span>
                                {comp.status && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusBadgeStyle(
                                      comp.status,
                                    )}`}
                                  >
                                    {comp.status}
                                  </span>
                                )}
                              </div>
                              {comp.purpose && (
                                <p className="mt-1 mb-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                                  {comp.purpose}
                                </p>
                              )}
                            </div>
                            {comp.recipe_id && (
                              <span className="flex-none rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                                配方: {comp.recipe_id}
                              </span>
                            )}
                          </div>

                          <LiveComponentSandbox
                            component={comp}
                            isSaving={savingCompId === comp.component_id}
                            onSavePreviewHtml={
                              resolvedProductId
                                ? (html) => handleSaveComponentPreviewHtml(comp, html)
                                : undefined
                            }
                          />

                          {cropSrc && (
                            <div className="aspect-[16/7] w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)]">
                              <SmartImage
                                src={cropSrc}
                                alt={`${comp.name} 视觉裁切参考`}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          )}

                          {(regionBindings.length > 0 || comp.used_by_screens.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {regionBindings.map((rb) => (
                                <span
                                  key={rb}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--accent)]"
                                >
                                  <MapPin className="h-3 w-3" />
                                  {rb}
                                </span>
                              ))}
                              {comp.used_by_screens.map((sid) => (
                                <span
                                  key={sid}
                                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                                >
                                  screen:{sid}
                                </span>
                              ))}
                            </div>
                          )}

                          {comp.states.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-medium text-[var(--muted)]">状态:</span>
                              {comp.states.map((st) => (
                                <span
                                  key={st}
                                  className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text)]"
                                >
                                  {st}
                                </span>
                              ))}
                            </div>
                          )}

                          {comp.props_ts && (
                            <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="font-mono text-[10.5px] font-semibold text-[var(--muted)]">
                                  Props (TypeScript)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyToClipboard(
                                      comp.props_ts ?? '',
                                      `已复制 ${comp.name} Props 定义`,
                                    )
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                                >
                                  <Copy className="h-3 w-3" />
                                  复制
                                </button>
                              </div>
                              <pre className="m-0 max-h-40 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                                {comp.props_ts}
                              </pre>
                            </div>
                          )}

                          {a11yRules.length > 0 && (
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/60 p-3">
                              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text)]">
                                <ShieldCheck className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
                                无障碍与交互守则 (A11y)
                              </div>
                              <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                                {a11yRules.map((rule) => (
                                  <li key={rule}>{rule}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {comp.code_snippet && (
                            <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-[var(--muted)]">
                                  <Code2 className="h-3 w-3" />
                                  参考实现片段
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyToClipboard(
                                      comp.code_snippet ?? '',
                                      `已复制 ${comp.name} 代码片段`,
                                    )
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                                >
                                  <Copy className="h-3 w-3" />
                                  复制
                                </button>
                              </div>
                              <pre className="m-0 max-h-44 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                                {comp.code_snippet}
                              </pre>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Global Style Recipes (distinct from single-component specs) */}
              <section className="flex flex-col gap-3.5 border-t border-[var(--border)] pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="m-0 text-[14.5px] font-bold text-[var(--text)]">风格配方</h2>
                    <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-2)]">
                      {styleRecipes.length}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-[var(--muted)]">
                    0 硬缺陷已验证的整页 / 视觉系统级风格配方（非单组件规约）
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {styleRecipes.map((recipe) => (
                    <article
                      key={recipe.id}
                      className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              风格配方
                            </span>
                            <h3 className="m-0 text-[15px] font-bold text-[var(--text)]">{recipe.title}</h3>
                            <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                              {recipe.framework}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                            {recipe.family_id} · {recipe.world_id}
                          </div>
                        </div>
                        <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tone-emerald-text)]">
                          <CheckCircle2 className="h-3 w-3" />0 硬缺陷
                        </span>
                      </div>

                      {recipe.layout_pattern && (
                        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                          {recipe.layout_pattern}
                        </p>
                      )}

                      {recipe.token_snippet && (
                        <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                          <pre className="m-0 max-h-36 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                            {recipe.token_snippet}
                          </pre>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(recipe.token_snippet, '已复制风格配方 Token 代码片段')
                            }
                            className="absolute top-2 right-2 inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                          >
                            <Copy className="h-3 w-3" />
                            复制
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      {activeAnnotatingRef && (
        <dialog
          open
          aria-modal="true"
          aria-label={`框选切片与局部钉注：${activeAnnotatingRef.title}`}
          className="fixed inset-0 z-50 m-0 flex h-full w-full max-w-none max-h-none items-center justify-center border-0 bg-black/70 p-3 backdrop-blur-sm sm:p-6"
        >
          <div className="flex max-h-[92vh] w-full max-w-[1280px] flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl">
            <div className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Crop className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="m-0 truncate text-[15px] font-bold text-[var(--text)]">
                    {activeAnnotatingRef.title}
                  </h2>
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                    {patternTypeLabel(activeAnnotatingRef.pattern_type)}
                  </span>
                  <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                    {(activeAnnotatingRef.annotations ?? []).length} 处局部钉注
                  </span>
                </div>
                <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--muted)]">
                  在截图上按住鼠标左键拖拽框选区域，填写标注名称与借鉴要点后可保存局部钉注或裁切为独立模式切片（按
                  Esc 关闭）。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭框选切片与钉注窗口"
                onClick={handleCloseAnnotator}
                disabled={Boolean(isSubmittingAnn)}
                className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_360px]">
              {/* Interactive Screenshot Stage */}
              <div className="flex min-h-0 items-center justify-center overflow-auto bg-[#0e0f12] p-4 sm:p-6">
                {(() => {
                  const modalImgSrc = resolveReferenceImageUrl(
                    activeAnnotatingRef.image_url,
                    captureBust[activeAnnotatingRef.ref_id],
                  );
                  const existingAnnotations = activeAnnotatingRef.annotations ?? [];
                  if (!modalImgSrc) {
                    return (
                      <div className="flex flex-col items-center gap-2 text-[var(--muted)]">
                        <ImageIcon className="h-7 w-7 opacity-50" />
                        <span className="text-[12px]">当前参考尚未加载可用截图</span>
                      </div>
                    );
                  }
                  return (
                    <div
                      ref={stageRef}
                      onPointerDown={handleStagePointerDown}
                      onPointerMove={handleStagePointerMove}
                      onPointerUp={handleStagePointerUp}
                      className="relative inline-block max-w-full cursor-crosshair select-none touch-none overflow-hidden rounded-xl border border-white/15 shadow-xl"
                    >
                      <img
                        src={modalImgSrc}
                        alt={activeAnnotatingRef.title}
                        draggable={false}
                        className="block max-h-[72vh] w-auto max-w-full object-contain pointer-events-none select-none"
                      />

                      {/* Existing Pinned BBox Overlays */}
                      {existingAnnotations.map((ann, idx) => {
                        const [x, y, w, h] = ann.bbox;
                        const isHovered = hoveredAnnId === ann.id;
                        return (
                          <div
                            key={ann.id || `${ann.label}-${idx}`}
                            onMouseEnter={() => setHoveredAnnId(ann.id)}
                            onMouseLeave={() => setHoveredAnnId((cur) => (cur === ann.id ? null : cur))}
                            style={{
                              left: `${clamp01(x) * 100}%`,
                              top: `${clamp01(y) * 100}%`,
                              width: `${clamp01(w) * 100}%`,
                              height: `${clamp01(h) * 100}%`,
                            }}
                            className={`group/pin absolute rounded-sm border-2 transition-colors ${
                              isHovered
                                ? 'z-20 border-amber-300 bg-amber-400/25 shadow-[0_0_0_2px_rgba(251,191,36,0.35)]'
                                : 'z-10 border-amber-400/90 bg-amber-400/10 hover:bg-amber-400/20'
                            }`}
                          >
                            <div className="pointer-events-none absolute -top-6 left-0 flex max-w-[260px] items-center gap-1 rounded bg-black/85 px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap text-amber-200 shadow">
                              <span className="font-mono text-[10px] text-amber-400">#{idx + 1}</span>
                              <span className="truncate">{ann.label}</span>
                            </div>
                            {isHovered && ann.takeaway && (
                              <div className="pointer-events-none absolute top-full left-0 z-30 mt-1.5 w-60 rounded-lg border border-amber-300/40 bg-black/92 p-2 text-[11px] leading-relaxed text-white shadow-lg">
                                <div className="font-semibold text-amber-200">{ann.label}</div>
                                <div className="mt-0.5 text-white/85">{ann.takeaway}</div>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {/* Active Drag Selection Box */}
                      {draftBbox && draftBbox[2] > 0 && draftBbox[3] > 0 && (
                        <div
                          style={{
                            left: `${draftBbox[0] * 100}%`,
                            top: `${draftBbox[1] * 100}%`,
                            width: `${draftBbox[2] * 100}%`,
                            height: `${draftBbox[3] * 100}%`,
                          }}
                          className="pointer-events-none absolute z-30 rounded-sm border-2 border-dashed border-sky-400 bg-sky-400/20 shadow-[0_0_0_1px_rgba(14,165,233,0.4)]"
                        >
                          <span className="absolute -top-6 left-0 rounded bg-sky-600 px-1.5 py-0.5 font-mono text-[10px] font-medium whitespace-nowrap text-white shadow">
                            {formatPct(draftBbox[0])}, {formatPct(draftBbox[1])} · {formatPct(draftBbox[2])}×
                            {formatPct(draftBbox[3])}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              {/* Inspector & Annotations Sidebar */}
              <div className="flex min-h-0 flex-col border-t border-[var(--border)] bg-[var(--panel)] lg:border-t-0 lg:border-l">
                <div className="flex flex-col gap-3 border-b border-[var(--border)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--text)]">
                      新建局部钉注 / 模式切片
                    </span>
                    {draftBbox ? (
                      <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]">
                        [{draftBbox.map((n) => n.toFixed(2)).join(', ')}]
                      </span>
                    ) : (
                      <span className="text-[11px] text-[var(--muted)]">未框选区域</span>
                    )}
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="pinboard-ann-label"
                      className="text-[11.5px] font-medium text-[var(--text-2)]"
                    >
                      标注名称
                    </label>
                    <input
                      id="pinboard-ann-label"
                      type="text"
                      value={annLabel}
                      onChange={(e) => setAnnLabel(e.target.value)}
                      placeholder="如：悬浮筛选胶囊栏 / 暗房音频波形条"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="pinboard-ann-takeaway"
                      className="text-[11.5px] font-medium text-[var(--text-2)]"
                    >
                      借鉴要点
                    </label>
                    <textarea
                      id="pinboard-ann-takeaway"
                      rows={3}
                      value={annTakeaway}
                      onChange={(e) => setAnnTakeaway(e.target.value)}
                      placeholder="写下值得复用的信息层级、间距节奏、状态反馈或文案技巧…"
                      className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>

                  {productSnapshot && (
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="pinboard-crop-target"
                        className="text-[11.5px] font-medium text-[var(--text-2)]"
                      >
                        同时钉入当前产品切片：
                      </label>
                      <select
                        id="pinboard-crop-target"
                        value={pinTargetScreenId}
                        onChange={(e) => setPinTargetScreenId(e.target.value)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      >
                        <option value="">全部/不限切片（{productSnapshot.title}）</option>
                        {(productSnapshot.flow?.nodes ?? []).map((n) => (
                          <option key={n.screen_id} value={n.screen_id}>
                            {n.title} ({n.route})
                          </option>
                        ))}
                        <option value="__none__">仅存参考库，不钉入产品</option>
                      </select>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 pt-1">
                    <Button
                      variant="primary"
                      type="button"
                      disabled={!draftBbox || !annLabel.trim() || Boolean(isSubmittingAnn)}
                      onClick={() => void handleSaveAnnotation()}
                      className="min-h-9 w-full justify-center text-xs"
                    >
                      {isSubmittingAnn === 'annotate' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          正在保存局部钉注…
                        </>
                      ) : (
                        <>
                          <Pin className="h-3.5 w-3.5" />
                          保存局部钉注
                        </>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      disabled={!draftBbox || !annLabel.trim() || Boolean(isSubmittingAnn)}
                      onClick={() => void handleCropPattern()}
                      className="min-h-9 w-full justify-center text-xs"
                    >
                      {isSubmittingAnn === 'crop' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          正在裁切独立切片…
                        </>
                      ) : (
                        <>
                          <Scissors className="h-3.5 w-3.5" />
                          裁切为独立模式切片
                        </>
                      )}
                    </Button>
                  </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-[var(--text)]">
                      已有局部钉注 ({(activeAnnotatingRef.annotations ?? []).length})
                    </span>
                    {draftBbox && (
                      <button
                        type="button"
                        onClick={() => setDraftBbox(null)}
                        className="cursor-pointer text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        清除当前框选
                      </button>
                    )}
                  </div>

                  {(activeAnnotatingRef.annotations ?? []).length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-2)]/50 px-3.5 py-6 text-center text-[11.5px] text-[var(--muted)]">
                      暂无局部钉注。直接在左侧截图拖拽画框即可开始拆解。
                    </div>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                      {(activeAnnotatingRef.annotations ?? []).map((ann, idx) => {
                        const isHovered = hoveredAnnId === ann.id;
                        return (
                          <li
                            key={ann.id || `${ann.label}-${idx}`}
                            onMouseEnter={() => setHoveredAnnId(ann.id)}
                            onMouseLeave={() => setHoveredAnnId((cur) => (cur === ann.id ? null : cur))}
                            className={`rounded-xl border p-2.5 transition-colors ${
                              isHovered
                                ? 'border-amber-400/70 bg-amber-500/10'
                                : 'border-[var(--border)] bg-[var(--panel-2)]/70'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] font-semibold text-[var(--text)]">
                                <span className="mr-1 font-mono text-[10.5px] text-[var(--accent)]">
                                  #{idx + 1}
                                </span>
                                {ann.label}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--muted)]">
                                {formatPct(ann.bbox[2])}×{formatPct(ann.bbox[3])}
                              </span>
                            </div>
                            {ann.takeaway && (
                              <p className="mt-1 mb-0 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                                {ann.takeaway}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>
        </dialog>
      )}
    </div>
  );
}
