/**
 * Taste Atelier v4 — Strictly Data-Driven Workspace Store + Pure ViewModel Selectors
 * Neutral Architectural Studio for schema_version: 2 (1:1 X-Ray Dissection + 6-Facet Subjects).
 * All network and persistence I/O lives exclusively in datasource.js (ZERO fetch() here).
 */

const LAYER_TONES = {
  D1: { color: '#18181B', layer: '首因与识别', tone: 'ink' },
  D2: { color: '#18181B', layer: '首因与识别', tone: 'ink' },
  D3: { color: '#52525B', layer: '注意力与交互经济学', tone: 'slate' },
  D4: { color: '#52525B', layer: '注意力与交互经济学', tone: 'slate' },
  D5: { color: '#A1A1AA', layer: '艺术指导与空间构图', tone: 'stone' },
  D6: { color: '#A1A1AA', layer: '艺术指导与空间构图', tone: 'stone' },
  D7: { color: '#D4D4D8', layer: '商业级完成度', tone: 'mist' },
  D8: { color: '#D4D4D8', layer: '商业级完成度', tone: 'mist' },
};

export const XRAY_MODES = [
  { id: 'real', label: '实景' },
  { id: 'xray', label: 'X-Ray 叠加' },
  { id: 'wireframe', label: '纯灰屏' },
];

export const INSPECTOR_TABS = [
  { id: 'band', label: '板块与文案' },
  { id: 'motion', label: '活体动效' },
  { id: 'tokens', label: '材质与流程' },
];

export const PLAYBOOK_KINDS = ['archetypes', 'presets', 'anti', 'upgrade', 'calibrations'];

export const AGENT_PAYLOAD_TABS = [
  { id: 'brief', label: '交付 Brief (.md)' },
  { id: 'jsx', label: 'React JSX' },
  { id: 'motion_css', label: 'motion.css' },
  { id: 'skeleton', label: 'skeleton.html' },
  { id: 'tokens', label: 'tokens.json' },
];

export const STATUS_META = {
  CRAFTED_PASS: { label: '卓越通过', tone: 'emerald' },
  NEEDS_UPGRADE: { label: '待升维', tone: 'amber' },
  BLOCKED: { label: '阻断', tone: 'crimson' },
  BENCHMARK_ANALYZED: { label: '标杆解构', tone: 'cobalt' },
  DRAFT: { label: '待补全', tone: 'muted' },
};

export const BAND_META = {
  crafted: { label: '卓越', tone: 'emerald' },
  mediocre: { label: '平庸', tone: 'amber' },
  broken: { label: '断裂', tone: 'crimson' },
};

export const PRODUCT_TYPE_LABEL = {
  'product-launch-site': '产品官网',
  'operational-workbench': '高频工作台',
  'analytics-dashboard': '数据指标台',
  'creation-studio': '创作画布',
  'docs-editorial': '文档阅读',
  'catalog-gallery': '画廊目录',
  hybrid: '复合应用',
};

export const FLOW_KIND_LABEL = {
  conversion: '商业转化流',
  ia_map: '全局信息架构',
  core_task: '核心任务流',
  onboarding: '首次引导流',
};

export const DIRECTION_LABEL = {
  overestimate: 'Agent 高估了',
  underestimate: 'Agent 低估了',
  misclassified: '维度归类有误',
};

export function statusInfo(status) {
  return STATUS_META[status] || { label: status || '未知', tone: 'muted' };
}

export function bandInfo(band) {
  return BAND_META[band] || { label: band || '—', tone: 'muted' };
}

export function rgbToHex(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  if (str.startsWith('#')) return str.toUpperCase();
  const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const r = Math.min(255, Number(m[1]));
  const g = Math.min(255, Number(m[2]));
  const b = Math.min(255, Number(m[3]));
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  const hex = '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();
  if (a < 0.99) return `${hex} · ${Math.round(a * 100)}%`;
  return hex;
}

/** Translate raw CSS transform/opacity diff strings into human spatial terms (zero raw matrix()). */
export function humanizeStyleDiff(raw) {
  const str = String(raw || '').trim();
  if (!str) return '';
  let out = str.replace(/matrix\(([^)]+)\)/gi, (_, inner) => {
    const parts = inner.split(',').map((s) => Number(s.trim()));
    if (parts.length !== 6 || parts.some((n) => Number.isNaN(n))) return '位移动画';
    const [a, , , d, tx, ty] = parts;
    const segs = [];
    if (Math.abs(tx) >= 0.5) segs.push(`X ${tx > 0 ? '+' : ''}${Math.round(tx)}px`);
    if (Math.abs(ty) >= 0.5) segs.push(`Y ${ty > 0 ? '+' : ''}${Math.round(ty)}px`);
    if (Math.abs(a - 1) >= 0.02 || Math.abs(d - 1) >= 0.02) segs.push(`缩放 ${a.toFixed(2)}×`);
    return segs.length ? segs.join(' · ') : '归位 (0px)';
  });
  out = out.replace(/\bnone\b/g, '原位');
  out = out.replace(/opacity\s+([\d.]+)\s*->\s*([\d.]+)/gi, (_, a, b) => `不透明度 ${Math.round(Number(a) * 100)}% → ${Math.round(Number(b) * 100)}%`);
  out = out.replace(/transform\s+/gi, '');
  return out;
}

export function parseHash(hashStr) {
  const raw = String(hashStr || '').replace(/^#/, '').replace(/^\/+/, '');
  if (!raw) return { space: 'studio', id: null, sub: null };
  const parts = raw.split('/').map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const head = parts[0];
  if (head === 'studio' || head === 'benchmarks') {
    return { space: 'studio', id: parts[1] || null, sub: parts[2] || null };
  }
  if (head === 'audits') return { space: 'audits', id: parts[1] || null, sub: null };
  if (head === 'playbook') return { space: 'playbook', id: null, sub: parts[1] || 'archetypes' };
  return { space: 'studio', id: null, sub: null };
}

export function buildHash(space, id, sub) {
  if (space === 'studio') {
    if (!id) return '#/studio';
    return sub && INSPECTOR_TABS.some((t) => t.id === sub)
      ? `#/studio/${encodeURIComponent(id)}/${encodeURIComponent(sub)}`
      : `#/studio/${encodeURIComponent(id)}`;
  }
  if (space === 'audits') return id ? `#/audits/${encodeURIComponent(id)}` : '#/audits';
  if (space === 'playbook') {
    const kind = PLAYBOOK_KINDS.includes(sub) ? sub : 'archetypes';
    return `#/playbook/${encodeURIComponent(kind)}`;
  }
  return '#/studio';
}

function buildSubjectBriefMarkdown(subject) {
  if (!subject) return '';
  const f = subject.facets || {};
  const layoutH = f.layout?.human_surface || {};
  const visualH = f.visual?.human_surface || {};
  const motionH = f.motion?.human_surface || {};
  const copyH = f.copy?.human_surface || {};
  const polishH = f.polish?.human_surface || {};
  const lines = [
    `# Agent 标杆交付包 · ${subject.name} (${subject.domain})`,
    `- **来源**: ${subject.url}`,
    `- **画布基准**: ${layoutH.canvas?.width || 1440}×${layoutH.canvas?.height || 0}px`,
    `- **为何值得借鉴**: ${subject.why_benchmark || subject.summary || ''}`,
    '',
    '## DO NOT COPY 红线',
    ...(subject.do_not_copy || []).map((d) => `- ${d}`),
    '',
    '## 1. 1:1 坐标板块骨架 (Layout Bands)',
    ...(layoutH.root?.children || []).map((b, i) => {
      const bb = b.bbox;
      const pos = bb ? `[x:${Math.round(bb.x)}, y:${Math.round(bb.y)}, ${Math.round(bb.width)}×${Math.round(bb.height)}]` : '';
      return `- ${String(i + 1).padStart(2, '0')} \`${b.type}\` **${b.label || b.id}** ${pos}`;
    }),
    '',
    '## 2. 动效编排摘要 (Choreography)',
    ...(motionH.choreography_groups || []).slice(0, 8).map((g) => `- \`${g.name}\` ×${g.count} · ${g.duration_ms}ms · stagger ${g.stagger_ms || 0}ms · ${g.easing || ''}`),
    '',
    '## 3. 视觉 Token 摘要',
    `- 极性: ${visualH.summary_tokens?.polarity || '—'} | 字体: ${(visualH.summary_tokens?.font_families || []).join(' / ')}`,
    '',
    '## 4. 文案与细节完成度',
    copyH.headline_formula ? `- 标题公式: ${copyH.headline_formula.pattern} → "${copyH.headline_formula.example}"` : '',
    ...(polishH.highlights || []).map((h) => `- **${h.title}**: ${h.evidence || ''}`),
  ];
  return lines.filter((l) => l !== undefined).join('\n');
}

function buildAuditBriefMarkdown(verdict, brain) {
  if (!verdict) return '';
  const dimMap = new Map((brain?.dimensions || []).map((d) => [d.id, d]));
  const lines = [
    `# Agent 整改 Brief · ${verdict.target}`,
    `- **综合得分**: ${verdict.computed?.weighted_score} / 100 (达标线 ${verdict.computed?.quality_bar}) · **状态**: ${verdict.computed?.status}`,
    `- **适用原型**: ${(verdict.archetypes || []).join(', ')}`,
    '',
    '## 优先修复平庸项',
    ...(verdict.mediocrity_findings || []).map((mf, i) => `${i + 1}. **[${mf.dimension}] ${mf.symptom}** → 参考 \`${mf.upgrade_ref || 'N/A'}\`\n   - 实证: ${mf.evidence}`),
    '',
    '## 八维得分明细',
    ...(verdict.dimension_scores || []).map((d) => `- ${d.id} ${dimMap.get(d.id)?.name || ''}: **${d.score}** (${d.band}) — ${d.gap_or_signature}`),
  ];
  return lines.join('\n');
}

export class WorkspaceStore {
  constructor(dataSource) {
    this.dataSource = dataSource;
    this.listeners = new Set();
    this.state = {
      loading: true,
      mutating: false,
      error: null,
      mode: dataSource.mode,
      canMutate: dataSource.canMutate(),
      workspace: null,
      ui: {
        activeSpace: 'studio',
        selectedSubjectId: null,
        xrayMode: 'xray',
        xrayOpacity: 75,
        selectedBandId: null,
        selectedControlId: null,
        inspectorTab: 'band',
        activeFlowId: null,
        activeFlowStep: 1,
        sandboxModalOpen: false,
        agentDrawerOpen: false,
        agentPayloadTab: 'brief',
        selectedVerdictId: null,
        compareMode: false,
        compareVerdictId: null,
        expandedDimId: null,
        calibrateOpen: false,
        calibrateDim: 'D3',
        patternDrawerId: null,
        brainSection: 'archetypes',
        brainSearch: '',
        brainArchFilter: '',
        brainDimFilter: '',
        lightbox: null,
        toast: null,
      },
    };
    this._toastTimer = null;
  }

  getState() { return this.state; }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _emit() { for (const fn of this.listeners) fn(this.state); }

  _patchUi(patch, { syncHash = false, clearToast = false } = {}) {
    const ui = { ...this.state.ui, ...patch };
    if (clearToast) {
      ui.toast = null;
      if (this._toastTimer) { clearTimeout(this._toastTimer); this._toastTimer = null; }
    }
    this.state = { ...this.state, ui };
    if (syncHash && typeof window !== 'undefined') {
      const next = this._currentHash();
      if (window.location.hash !== next) window.location.hash = next;
    }
    this._emit();
  }

  _currentHash() {
    const u = this.state.ui;
    if (u.activeSpace === 'studio') return buildHash('studio', u.selectedSubjectId, u.inspectorTab);
    if (u.activeSpace === 'audits') return buildHash('audits', u.selectedVerdictId);
    return buildHash('playbook', null, u.brainSection);
  }

  showToast(message, tone = 'neutral') {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.state = { ...this.state, ui: { ...this.state.ui, toast: { message, tone } } };
    this._emit();
    this._toastTimer = setTimeout(() => {
      this.state = { ...this.state, ui: { ...this.state.ui, toast: null } };
      this._emit();
    }, 3200);
  }

  async init(initialHash = '') {
    this.state = { ...this.state, loading: true, error: null };
    this._emit();
    try {
      const ws = await this.dataSource.loadWorkspace();
      this._hydrateWorkspace(ws, initialHash);
    } catch (err) {
      this.state = { ...this.state, loading: false, error: err?.message || String(err) };
      this._emit();
    }
  }

  async rebuildWorkspace() {
    this.state = { ...this.state, mutating: true };
    this._emit();
    try {
      const ws = await this.dataSource.rebuild();
      this._hydrateWorkspace(ws, typeof window !== 'undefined' ? window.location.hash : '');
      this.showToast('工作区数据已刷新', 'emerald');
    } catch (err) {
      this.state = { ...this.state, mutating: false };
      this._emit();
      this.showToast(`刷新失败: ${err?.message || err}`, 'crimson');
    }
  }

  async submitCalibration(payload) {
    this.state = { ...this.state, mutating: true };
    this._emit();
    try {
      const ws = await this.dataSource.submitCalibration(payload);
      this._hydrateWorkspace(ws, typeof window !== 'undefined' ? window.location.hash : '');
      this._patchUi({ calibrateOpen: false });
      this.showToast('已记录你的审美分歧校准', 'emerald');
    } catch (err) {
      this.state = { ...this.state, mutating: false };
      this._emit();
      this.showToast(`保存失败: ${err?.message || err}`, 'crimson');
    }
  }

  _hydrateWorkspace(ws, hashStr) {
    const subjects = ws.subjects || [];
    const verdicts = [...(ws.verdicts || [])].sort(
      (a, b) => (a.computed?.weighted_score ?? 999) - (b.computed?.weighted_score ?? 999)
    );
    const normalized = { ...ws, subjects, verdicts };
    const route = parseHash(hashStr);

    const defaultSubj = subjects.find((s) => s.id === route.id) || subjects[0] || null;
    const defaultBands = defaultSubj?.facets?.layout?.human_surface?.root?.children || [];
    const defaultFlows = defaultSubj?.facets?.flows?.human_surface?.flows || [];
    const defaultVerdict = verdicts.find((v) => v.id === route.id) || verdicts[0] || null;
    const compareVerdict = verdicts.find((v) => v.id !== defaultVerdict?.id) || defaultVerdict || null;

    const ui = {
      ...this.state.ui,
      activeSpace: route.space,
      selectedSubjectId: defaultSubj?.id || null,
      selectedBandId: defaultBands[0]?.id || null,
      selectedControlId: null,
      inspectorTab: INSPECTOR_TABS.some((t) => t.id === route.sub) ? route.sub : 'band',
      activeFlowId: defaultFlows[0]?.id || null,
      activeFlowStep: 1,
      selectedVerdictId: defaultVerdict?.id || null,
      compareVerdictId: compareVerdict?.id || null,
      brainSection: route.space === 'playbook' && PLAYBOOK_KINDS.includes(route.sub) ? route.sub : this.state.ui.brainSection,
    };

    this.state = { ...this.state, loading: false, mutating: false, error: null, workspace: normalized, ui };
    this._emit();
  }

  applyRoute(hashStr) {
    const ws = this.state.workspace;
    if (!ws) return;
    const route = parseHash(hashStr);
    const patch = { activeSpace: route.space, sandboxModalOpen: false, lightbox: null };
    if (route.space === 'studio') {
      const subj = ws.subjects.find((s) => s.id === route.id) || ws.subjects.find((s) => s.id === this.state.ui.selectedSubjectId) || ws.subjects[0];
      if (subj && subj.id !== this.state.ui.selectedSubjectId) {
        const bands = subj.facets?.layout?.human_surface?.root?.children || [];
        const flows = subj.facets?.flows?.human_surface?.flows || [];
        patch.selectedSubjectId = subj.id;
        patch.selectedBandId = bands[0]?.id || null;
        patch.selectedControlId = null;
        patch.activeFlowId = flows[0]?.id || null;
        patch.activeFlowStep = 1;
      }
      if (route.sub && INSPECTOR_TABS.some((t) => t.id === route.sub)) patch.inspectorTab = route.sub;
    } else if (route.space === 'audits') {
      if (route.id && ws.verdicts.some((v) => v.id === route.id)) patch.selectedVerdictId = route.id;
    } else if (route.space === 'playbook') {
      if (route.sub && PLAYBOOK_KINDS.includes(route.sub)) patch.brainSection = route.sub;
    }
    this._patchUi(patch, { clearToast: true });
  }

  setSpace(space) { this._patchUi({ activeSpace: space, sandboxModalOpen: false, patternDrawerId: null, agentDrawerOpen: false }, { syncHash: true, clearToast: true }); }
  selectSubject(id) {
    const subj = (this.state.workspace?.subjects || []).find((s) => s.id === id);
    if (!subj) return;
    const bands = subj.facets?.layout?.human_surface?.root?.children || [];
    const flows = subj.facets?.flows?.human_surface?.flows || [];
    this._patchUi({
      activeSpace: 'studio',
      selectedSubjectId: id,
      selectedBandId: bands[0]?.id || null,
      selectedControlId: null,
      activeFlowId: flows[0]?.id || null,
      activeFlowStep: 1,
      sandboxModalOpen: false,
    }, { syncHash: true, clearToast: true });
  }
  stepSubject(delta) {
    const list = this.state.workspace?.subjects || [];
    if (list.length < 2) return;
    const idx = list.findIndex((s) => s.id === this.state.ui.selectedSubjectId);
    const next = list[(idx + delta + list.length) % list.length];
    if (next) this.selectSubject(next.id);
  }
  setXrayMode(mode) { if (XRAY_MODES.some((m) => m.id === mode)) this._patchUi({ xrayMode: mode }); }
  setXrayOpacity(val) { this._patchUi({ xrayOpacity: Math.max(15, Math.min(95, Number(val) || 75)) }); }
  selectBand(bandId, controlId = null) { this._patchUi({ selectedBandId: bandId, selectedControlId: controlId }); }
  setInspectorTab(tab) { if (INSPECTOR_TABS.some((t) => t.id === tab)) this._patchUi({ inspectorTab: tab }, { syncHash: true }); }
  selectFlow(flowId) { this._patchUi({ activeFlowId: flowId, activeFlowStep: 1 }); }
  selectFlowStep(order) { this._patchUi({ activeFlowStep: Number(order) || 1 }); }
  openSandboxModal() { this._patchUi({ sandboxModalOpen: true }); }
  closeSandboxModal() { this._patchUi({ sandboxModalOpen: false }); }
  openAgentDrawer(tab = 'brief') { this._patchUi({ agentDrawerOpen: true, agentPayloadTab: tab }); }
  closeAgentDrawer() { this._patchUi({ agentDrawerOpen: false }); }
  setAgentPayloadTab(tab) { this._patchUi({ agentPayloadTab: tab }); }

  selectVerdict(id) {
    const verdicts = this.state.workspace?.verdicts || [];
    if (!verdicts.some((v) => v.id === id)) return;
    const patch = { activeSpace: 'audits', selectedVerdictId: id, expandedDimId: null, calibrateOpen: false };
    if (this.state.ui.compareVerdictId === id) {
      const alt = verdicts.find((v) => v.id !== id);
      if (alt) patch.compareVerdictId = alt.id;
    }
    this._patchUi(patch, { syncHash: true, clearToast: true });
  }
  toggleCompare() { this._patchUi({ compareMode: !this.state.ui.compareMode }); }
  selectCompareVerdict(id) { this._patchUi({ compareVerdictId: id }); }
  toggleDim(dimId) { this._patchUi({ expandedDimId: this.state.ui.expandedDimId === dimId ? null : dimId }); }
  openCalibrate(dimId) { this._patchUi({ calibrateOpen: true, calibrateDim: dimId || 'D3' }); }
  closeCalibrate() { this._patchUi({ calibrateOpen: false }); }
  openPatternDrawer(id) { this._patchUi({ patternDrawerId: id }); }
  closePatternDrawer() { this._patchUi({ patternDrawerId: null }); }

  setBrainSection(sec) { if (PLAYBOOK_KINDS.includes(sec)) this._patchUi({ activeSpace: 'playbook', brainSection: sec }, { syncHash: true, clearToast: true }); }
  setBrainFilters(patch) { this._patchUi(patch); }
  clearBrainFilters() { this._patchUi({ brainSearch: '', brainArchFilter: '', brainDimFilter: '' }); }
  openLightbox(src, caption = '') { this._patchUi({ lightbox: { src, caption } }); }
  closeLightbox() { this._patchUi({ lightbox: null }); }
}

/* ===================== Pure ViewModel Selectors ===================== */

export function selectHeaderVM(state) {
  const ws = state.workspace;
  const c = ws?.counts || {};
  return {
    activeSpace: state.ui.activeSpace,
    mode: state.mode,
    mutating: state.mutating,
    tabs: [
      { id: 'studio', label: '标杆解剖', shortLabel: '标杆', count: c.subjects || 0 },
      { id: 'audits', label: '走查与整改', shortLabel: '走查', count: c.verdicts || 0 },
      { id: 'playbook', label: '评判大脑', shortLabel: '大脑', count: (c.anti_patterns || 0) + (c.upgrade_patterns || 0) },
    ],
  };
}

export function selectStudioVM(state) {
  const ws = state.workspace;
  const subjects = ws?.subjects || [];
  const active = subjects.find((s) => s.id === state.ui.selectedSubjectId) || subjects[0] || null;
  if (!active) return { subjects: [], active: null };

  const f = active.facets || {};
  const layoutH = f.layout?.human_surface || {};
  const visualH = f.visual?.human_surface || {};
  const visualA = f.visual?.agent_payload || {};
  const motionH = f.motion?.human_surface || {};
  const motionA = f.motion?.agent_payload || {};
  const flowsH = f.flows?.human_surface || {};
  const copyH = f.copy?.human_surface || {};
  const polishH = f.polish?.human_surface || {};

  const canvas = layoutH.canvas || { width: 1440, height: 3600, full_image_url: '' };
  const bands = (layoutH.root?.children || []).map((band, idx) => ({
    ...band,
    index: idx + 1,
    selected: band.id === state.ui.selectedBandId,
    controls: (band.children || []).map((ch) => ({
      ...ch,
      selected: ch.id === state.ui.selectedControlId,
    })),
  }));
  const selectedBand = bands.find((b) => b.selected) || bands[0] || null;
  const selectedControl = selectedBand?.controls.find((c) => c.id === state.ui.selectedControlId) || null;

  // Deduplicate & clean visual tokens (hex colors, no duplicate button 14px)
  const rawTokens = visualA.tokens || {};
  const seenColors = new Set();
  const colorSwatches = [
    ...(visualH.summary_tokens?.surface_colors || []),
    ...(rawTokens.surface_colors || []),
    ...(rawTokens.text_colors || []),
  ]
    .map((raw) => ({ raw, hex: rgbToHex(raw) }))
    .filter((c) => {
      if (!c.hex || seenColors.has(c.hex)) return false;
      seenColors.add(c.hex);
      return true;
    })
    .slice(0, 12);

  const seenTypo = new Set();
  const typography = (rawTokens.typography || []).filter((t) => {
    const key = `${t.tag}-${Math.round(Number(t.fontSize || 0))}-${t.fontWeight || ''}`;
    if (seenTypo.has(key)) return false;
    seenTypo.add(key);
    return true;
  }).slice(0, 8);

  const flows = flowsH.flows || [];
  const activeFlow = flows.find((fl) => fl.id === state.ui.activeFlowId) || flows[0] || null;

  const humanizedDiffs = (motionA.style_diffs || []).map((d) => ({
    scrollLabel: `Y ${d.from_scrollY ?? 0} → ${d.to_scrollY ?? 0}px`,
    selector: d.selector || 'element',
    summary: humanizeStyleDiff(d.summary || Object.entries(d.changes || {}).map(([k, v]) => `${k} ${v.from} -> ${v.to}`).join('; ')),
  }));

  return {
    subjects: subjects.map((s) => ({
      id: s.id,
      name: s.name,
      domain: s.domain,
      typeLabel: PRODUCT_TYPE_LABEL[s.product_type] || s.product_type,
      active: s.id === active.id,
    })),
    xrayMode: state.ui.xrayMode,
    xrayOpacity: state.ui.xrayOpacity,
    inspectorTab: state.ui.inspectorTab,
    sandboxModalOpen: state.ui.sandboxModalOpen,
    active: {
      id: active.id,
      name: active.name,
      domain: active.domain,
      url: active.url,
      typeLabel: PRODUCT_TYPE_LABEL[active.product_type] || active.product_type,
      whyBenchmark: active.why_benchmark || active.summary || '',
      doNotCopy: active.do_not_copy || [],
      canvas,
      bands,
      selectedBand,
      selectedControl,
      copy: copyH,
      polish: polishH,
      motion: {
        sandboxUrl: motionH.sandbox_url || '',
        contactSheetUrl: motionH.contact_sheet_url || '',
        animationsCount: motionH.animations_count || 0,
        reducedMotionCount: motionH.reduced_motion_rules_detected || 0,
        keyframesCount: motionH.css_stats?.keyframes_rules || 0,
        choreographyGroups: motionH.choreography_groups || [],
        diffs: humanizedDiffs,
      },
      visual: {
        desktopUrl: visualH.desktop_url || '',
        mobileUrl: visualH.mobile_url || '',
        polarity: visualH.summary_tokens?.polarity || '—',
        fontFamilies: visualH.summary_tokens?.font_families || [],
        colorSwatches,
        typography,
        radii: (visualH.summary_tokens?.border_radii || []).slice(0, 8),
        gaps: (visualH.summary_tokens?.gaps || []).slice(0, 8),
      },
      flows: flows.map((fl) => ({
        ...fl,
        kindLabel: FLOW_KIND_LABEL[fl.kind] || fl.kind,
        active: fl.id === activeFlow?.id,
      })),
      activeFlow,
      activeFlowStep: state.ui.activeFlowStep,
      briefMarkdown: buildSubjectBriefMarkdown(active),
    },
  };
}

export function selectAgentDrawerVM(state) {
  if (!state.ui.agentDrawerOpen) return null;
  const subj = (state.workspace?.subjects || []).find((s) => s.id === state.ui.selectedSubjectId) || state.workspace?.subjects?.[0];
  if (!subj) return null;
  const f = subj.facets || {};
  const payloads = {
    brief: buildSubjectBriefMarkdown(subj),
    jsx: f.layout?.agent_payload?.jsx || '// No JSX payload',
    motion_css: f.motion?.agent_payload?.motion_css || '/* No motion.css extracted */',
    skeleton: f.visual?.agent_payload?.skeleton_html || '<!-- No skeleton HTML -->',
    tokens: JSON.stringify(f.visual?.agent_payload?.tokens || {}, null, 2),
  };
  const activeTab = state.ui.agentPayloadTab || 'brief';
  return {
    subjectName: subj.name,
    domain: subj.domain,
    activeTab,
    tabs: AGENT_PAYLOAD_TABS.map((t) => ({ ...t, active: t.id === activeTab })),
    content: payloads[activeTab] || '',
    briefMarkdown: payloads.brief,
  };
}

export function selectAuditsVM(state) {
  const ws = state.workspace;
  const verdicts = ws?.verdicts || [];
  const brain = ws?.brain || {};
  const dimMap = new Map((brain.dimensions || []).map((d) => [d.id, d]));
  const apMap = new Map((brain.anti_patterns || []).map((a) => [a.id, a]));
  const upMap = new Map((brain.upgrade_patterns || []).map((u) => [u.id, u]));
  const cals = brain.calibrations || [];

  const active = verdicts.find((v) => v.id === state.ui.selectedVerdictId) || verdicts[0] || null;
  const compare = verdicts.find((v) => v.id === state.ui.compareVerdictId && v.id !== active?.id) || verdicts.find((v) => v.id !== active?.id) || null;

  const items = verdicts.map((v) => {
    const weakest = [...(v.dimension_scores || [])].sort((a, b) => a.score - b.score)[0] || null;
    return {
      id: v.id,
      target: v.target,
      score: v.computed?.weighted_score ?? 0,
      status: statusInfo(v.computed?.status),
      weakest,
      active: v.id === active?.id,
    };
  });

  if (!active) return { items, active: null, compareMode: false, compare: null };

  const dimensions = (active.dimension_scores || []).map((d) => ({
    ...d,
    name: dimMap.get(d.id)?.name || d.id,
    weight: active.weights?.[d.id] ?? 12,
    bandMeta: bandInfo(d.band),
    selected: state.ui.expandedDimId === d.id,
  }));
  const weakestDim = [...dimensions].sort((a, b) => a.score - b.score)[0] || null;
  const findings = (active.mediocrity_findings || []).map((mf) => {
    const linked = upMap.get(mf.upgrade_ref) || apMap.get(mf.upgrade_ref) || null;
    return {
      ...mf,
      dimName: dimMap.get(mf.dimension)?.name || mf.dimension,
      linkedKind: apMap.has(mf.upgrade_ref) ? 'AP' : 'UP',
      linkedTitle: linked?.title || '',
    };
  });
  const checks = active.expectation_checks || [];
  const failingChecks = checks.filter((c) => !c.passed);
  const passingChecks = checks.filter((c) => c.passed);
  const targetCals = cals.filter((c) => c.target === active.target || c.target === active.id);

  let compareRows = [];
  if (state.ui.compareMode && compare) {
    const rMap = new Map((compare.dimension_scores || []).map((d) => [d.id, d]));
    compareRows = dimensions.map((l) => {
      const r = rMap.get(l.id) || { score: 0 };
      return { id: l.id, name: l.name, left: l.score, right: r.score, delta: l.score - r.score };
    });
  }

  return {
    items,
    compareMode: state.ui.compareMode,
    canCompare: verdicts.length >= 2,
    compareTarget: compare,
    compareRows,
    calibrateOpen: state.ui.calibrateOpen,
    calibrateDim: state.ui.calibrateDim,
    active: {
      ...active,
      status: statusInfo(active.computed?.status),
      weakestDim,
      dimensions,
      findings,
      failingChecks,
      passingChecks,
      targetCals,
      screenshots: active.evidence_artifacts?.screenshots || [],
      briefMarkdown: buildAuditBriefMarkdown(active, brain),
    },
  };
}

export function selectPatternDrawerVM(state) {
  const id = state.ui.patternDrawerId;
  if (!id || !state.workspace) return null;
  const brain = state.workspace.brain || {};
  const item = (brain.upgrade_patterns || []).find((u) => u.id === id) || (brain.anti_patterns || []).find((a) => a.id === id);
  if (!item) return null;
  const isAP = (brain.anti_patterns || []).some((a) => a.id === id);
  const subjects = state.workspace.subjects || [];
  const citations = (state.workspace.verdicts || [])
    .filter((v) => (v.mediocrity_findings || []).some((m) => m.upgrade_ref === id))
    .map((v) => ({ id: v.id, target: v.target, score: v.computed?.weighted_score }));
  return {
    id,
    kind: isAP ? 'AP' : 'UP',
    item,
    citations,
    studioRefs: subjects.slice(0, 3).map((s) => ({ id: s.id, name: s.name, domain: s.domain })),
    directive: isAP
      ? `请规避反模式 [${id}] ${item.title}：${item.fix_direction || ''}`
      : `请按升维模式 [${id}] ${item.title} 改造：从「${item.mediocre_default || ''}」升级为「${item.upgraded_expression || ''}」。`,
  };
}

export function selectPlaybookVM(state) {
  const brain = state.workspace?.brain || {};
  const u = state.ui;
  const q = (u.brainSearch || '').trim().toLowerCase();
  const arch = u.brainArchFilter;
  const dim = u.brainDimFilter;
  const matchItem = (it) => {
    if (arch && !(it.archetypes || []).includes(arch)) return false;
    if (dim && !(it.dimensions || []).includes(dim)) return false;
    if (q) {
      const hay = `${it.id || ''} ${it.title || ''} ${it.name || ''} ${it.observable_signal || ''} ${it.upgraded_expression || ''} ${it.note || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };
  const verdicts = state.workspace?.verdicts || [];
  const citeMap = new Map();
  for (const v of verdicts) {
    for (const mf of v.mediocrity_findings || []) {
      if (!mf.upgrade_ref) continue;
      if (!citeMap.has(mf.upgrade_ref)) citeMap.set(mf.upgrade_ref, []);
      const arr = citeMap.get(mf.upgrade_ref);
      if (!arr.some((x) => x.id === v.id)) arr.push({ id: v.id, target: v.target });
    }
  }
  return {
    section: u.brainSection,
    search: u.brainSearch,
    archFilter: arch,
    dimFilter: dim,
    hasFilters: Boolean(q || arch || dim),
    archetypes: (brain.archetypes || []).map((a) => ({
      ...a,
      weightSegments: Object.entries(a.dimension_weights || {}).map(([dId, w]) => ({
        id: dId,
        weight: w,
        color: LAYER_TONES[dId]?.color || '#52525B',
        layer: LAYER_TONES[dId]?.layer || '',
      })),
    })),
    presets: brain.presets || [],
    antiPatterns: (brain.anti_patterns || []).filter(matchItem).map((a) => ({ ...a, citations: citeMap.get(a.id) || [] })),
    upgradePatterns: (brain.upgrade_patterns || []).filter(matchItem).map((up) => ({ ...up, citations: citeMap.get(up.id) || [] })),
    calibrations: (brain.calibrations || []).filter(matchItem),
    dimensions: brain.dimensions || [],
    allArchetypes: brain.archetypes || [],
    counts: {
      archetypes: (brain.archetypes || []).length,
      presets: (brain.presets || []).length,
      anti: (brain.anti_patterns || []).length,
      upgrade: (brain.upgrade_patterns || []).length,
      calibrations: (brain.calibrations || []).length,
    },
  };
}
