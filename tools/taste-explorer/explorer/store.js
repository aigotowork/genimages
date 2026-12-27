/**
 * Taste Atelier v5 — Distilled, Quiet, Strictly Data-Driven Store + Pure ViewModels
 * Grounded in impeccable (distill + quieter + <=4 working memory) & refactoring-ui.
 * ZERO fetch() calls here — all I/O lives exclusively in datasource.js.
 */

const LAYER_TONES = {
  D1: { color: '#18181B', layer: '首因与识别' },
  D2: { color: '#18181B', layer: '首因与识别' },
  D3: { color: '#52525B', layer: '注意力与交互' },
  D4: { color: '#52525B', layer: '注意力与交互' },
  D5: { color: '#A1A1AA', layer: '构图与材质' },
  D6: { color: '#A1A1AA', layer: '构图与材质' },
  D7: { color: '#D4D4D8', layer: '商业完成度' },
  D8: { color: '#D4D4D8', layer: '商业完成度' },
};

export const XRAY_MODES = [
  { id: 'real', label: '实景' },
  { id: 'xray', label: 'X-Ray 叠加' },
  { id: 'wireframe', label: '纯灰屏' },
];

export const INSPECTOR_TABS = [
  { id: 'outline', label: '结构与文案' },
  { id: 'motion', label: '动效编排' },
  { id: 'tokens', label: '材质与流程' },
];

export const PLAYBOOK_KINDS = ['archetypes', 'rules', 'presets', 'calibrations'];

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

export const PRIMITIVE_LABEL = {
  StickyBar: '顶部导航',
  SplitStage: '双栏主舞台',
  StackSection: '纵向内容带',
  BentoGrid: '网格展示',
  ComparisonMatrix: '方案对照',
  FooterBand: '页脚收口',
  TabBar: '切换栏',
  CodeStage: '代码舞台',
  MediaShowcase: '实景媒体',
  Action: '行动按钮',
};

export const FLOW_KIND_LABEL = {
  conversion: '商业转化流',
  ia_map: '信息架构',
  core_task: '核心任务流',
  onboarding: '首次引导',
};

export const LENS_LABEL = {
  layout: '空间骨架',
  visual: '视觉材质',
  motion: '动效编排',
  flows: '交互流程',
  copy: '文案对比',
  polish: '细节完成度',
};

export const DIRECTION_LABEL = {
  overestimate: 'Agent 高估了',
  underestimate: 'Agent 低估了',
  misclassified: '归类有误',
};

export function statusInfo(status) {
  return STATUS_META[status] || { label: status || '未知', tone: 'muted' };
}

/** Strip CSS-module / Webpack hash prefixes (e.g. intro-choreography-module__maK-Fq__tileIn -> tileIn). */
export function humanizeAnimName(raw) {
  const str = String(raw || '').trim();
  if (!str) return '动画轨道';
  // Handle foo-module__hash__realName
  const parts = str.split('__');
  let clean = parts.length >= 3 ? parts[parts.length - 1] : str;
  clean = clean.replace(/^waapi-animation$/i, '交互过渡 (WAAPI)');
  return clean;
}

export function formatColorToken(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  if (str.startsWith('#')) return { raw: str, label: str.toUpperCase() };
  const rgb = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgb) {
    const hex = '#' + [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('').toUpperCase();
    const a = rgb[4] !== undefined ? Number(rgb[4]) : 1;
    return { raw: str, label: a < 0.99 ? `${hex} · ${Math.round(a * 100)}%` : hex };
  }
  // Modern CSS color spaces (lab / oklab / oklch)
  const lab = str.match(/^lab\(\s*([\d.]+)/i);
  if (lab) {
    const L = Math.round(Number(lab[1]));
    return { raw: str, label: L < 15 ? '深黑基底' : L > 90 ? '纯白前景' : `中性灰 (L${L})` };
  }
  const oklab = str.match(/^oklab\(\s*([\d.]+)(?:.*\/\s*([\d.]+))?/i);
  if (oklab) {
    const L = Math.round(Number(oklab[1]) * 100);
    const a = oklab[2] !== undefined ? Math.round(Number(oklab[2]) * 100) : 100;
    return { raw: str, label: a < 100 ? `半透明表面 · ${a}%` : `表面层 (L${L})` };
  }
  return null;
}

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
    return segs.length ? segs.join(' · ') : '归位';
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
  if (head === 'studio' || head === 'benchmarks') return { space: 'studio', id: parts[1] || null, sub: parts[2] || null };
  if (head === 'compiler' || head === 'kits') return { space: 'compiler', id: parts[1] || null, sub: parts[2] || null };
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
  if (space === 'compiler') return id ? `#/compiler/${encodeURIComponent(id)}` : '#/compiler';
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
    '## 1. 1:1 坐标板块骨架',
    ...(layoutH.root?.children || []).map((b, i) => {
      const bb = b.bbox;
      const pos = bb ? `[x:${Math.round(bb.x)}, y:${Math.round(bb.y)}, ${Math.round(bb.width)}×${Math.round(bb.height)}]` : '';
      return `- ${String(i + 1).padStart(2, '0')} \`${b.type}\` **${b.label || b.id}** ${pos}`;
    }),
    '',
    '## 2. 动效编排摘要',
    ...(motionH.choreography_groups || []).slice(0, 8).map((g) => `- \`${humanizeAnimName(g.name)}\` ×${g.count} · ${g.duration_ms}ms · stagger ${g.stagger_ms || 0}ms`),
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
  return [
    `# Agent 整改 Brief · ${verdict.target}`,
    `- **综合得分**: ${verdict.computed?.weighted_score} / 100 (达标线 ${verdict.computed?.quality_bar}) · **状态**: ${verdict.computed?.status}`,
    '',
    '## 优先整改队列',
    ...(verdict.mediocrity_findings || []).map((mf, i) => `${i + 1}. **[${mf.dimension}] ${mf.symptom}** → 参考 \`${mf.upgrade_ref || 'N/A'}\`\n   - 实证: ${mf.evidence}`),
    '',
    '## 八维得分明细',
    ...(verdict.dimension_scores || []).map((d) => `- ${d.id} ${dimMap.get(d.id)?.name || ''}: **${d.score}** (${d.band}) — ${d.gap_or_signature}`),
  ].join('\n');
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
        xrayMode: 'real',       // F1: Default to CLEAN unobstructed 实景!
        xrayOpacity: 30,        // F1: Quiet 30% veil when X-Ray is enabled
        selectedBandId: null,   // No glued Band 01 overlay on initial load
        selectedControlId: null,
        inspectorTab: 'outline',
        mobileStudioPane: 'canvas', // F3: Mobile toggle 画布 | 解剖
        activeFlowId: null,
        activeFlowStep: 1,
        sandboxModalOpen: false,
        sliceModalOpen: false,
        agentDrawerOpen: false,
        agentPayloadTab: 'brief',
        kitMode: 'audit-transform',
        kitVerdictId: null,
        kitArchetypeId: 'creation-studio',
        kitExpectationId: 'editorial-light-craft',
        kitLensFilter: 'all',
        kitSelectedSliceIds: [],
        compiledKit: null,
        kitShowRawMd: false,
        selectedVerdictId: null,
        compareMode: false,
        compareVerdictId: null,
        expandedDimId: null,
        calibrateOpen: false,
        calibrateDim: 'D3',
        patternDrawerId: null,
        brainSection: 'archetypes',
        brainRuleKind: 'all',   // all | anti | upgrade inside merged 评判规则 tab
        brainSearch: '',
        brainArchFilter: '',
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
    if (u.activeSpace === 'compiler') return buildHash('compiler', u.kitMode === 'audit-transform' ? u.kitVerdictId : u.kitArchetypeId);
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
    }, 3000);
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
      const res = await this.dataSource.submitCalibration(payload);
      const ws = res?.workspace || res;
      this._hydrateWorkspace(ws, typeof window !== 'undefined' ? window.location.hash : '');
      this._patchUi({ calibrateOpen: false });
      this.showToast('已记录你的审美分歧校准', 'emerald');
    } catch (err) {
      this.state = { ...this.state, mutating: false };
      this._emit();
      this.showToast(`保存失败: ${err?.message || err}`, 'crimson');
    }
  }

  async extractGoldenSlice(payload) {
    this.state = { ...this.state, mutating: true };
    this._emit();
    try {
      const res = await this.dataSource.extractSlice(payload);
      const ws = res?.workspace || this.state.workspace;
      this._hydrateWorkspace(ws, typeof window !== 'undefined' ? window.location.hash : '');
      this._patchUi({ sliceModalOpen: false });
      this.showToast(`已提取黄金切片：${res?.slice?.title || payload.title}`, 'emerald');
    } catch (err) {
      this.state = { ...this.state, mutating: false };
      this._emit();
      this.showToast(`提取失败: ${err?.message || err}`, 'crimson');
    }
  }

  async compileDesignKit({ recordUsage = false } = {}) {
    const ws = this.state.workspace;
    if (!ws) return;
    const u = this.state.ui;
    const req = {
      verdict_id: u.kitMode === 'audit-transform' ? u.kitVerdictId : null,
      archetypes: u.kitMode === 'greenfield' ? [u.kitArchetypeId] : null,
      expectation_id: u.kitMode === 'greenfield' ? u.kitExpectationId : null,
      slice_ids: u.kitSelectedSliceIds.length ? u.kitSelectedSliceIds : null,
      max_slices: 3,
      record_usage: recordUsage,
    };
    this.state = { ...this.state, mutating: true };
    this._emit();
    try {
      const res = await this.dataSource.compileKit(req);
      if (res && res.kit) {
        if (res.workspace) {
          this._hydrateWorkspace(res.workspace, typeof window !== 'undefined' ? window.location.hash : '');
        }
        this.state = { ...this.state, mutating: false };
        this._patchUi({ compiledKit: res.kit });
        if (recordUsage) this.showToast('已编译实现包并记录切片冷却次数', 'emerald');
      } else {
        const localKit = buildLocalDesignKit(ws, u);
        this.state = { ...this.state, mutating: false };
        this._patchUi({ compiledKit: localKit });
      }
    } catch (err) {
      const localKit = buildLocalDesignKit(ws, u);
      this.state = { ...this.state, mutating: false };
      this._patchUi({ compiledKit: localKit });
      this.showToast(`已使用本地离线编译: ${err?.message || err}`, 'neutral');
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
    const defaultFlows = defaultSubj?.facets?.flows?.human_surface?.flows || [];
    const defaultVerdict = verdicts.find((v) => v.id === route.id) || verdicts[0] || null;
    const compareVerdict = verdicts.find((v) => v.id !== defaultVerdict?.id) || defaultVerdict || null;

    const ui = {
      ...this.state.ui,
      activeSpace: route.space,
      selectedSubjectId: defaultSubj?.id || null,
      selectedBandId: null,
      selectedControlId: null,
      inspectorTab: INSPECTOR_TABS.some((t) => t.id === route.sub) ? route.sub : 'outline',
      activeFlowId: defaultFlows[0]?.id || null,
      activeFlowStep: 1,
      selectedVerdictId: defaultVerdict?.id || null,
      compareVerdictId: compareVerdict?.id || null,
      kitVerdictId: (route.space === 'compiler' && verdicts.some((v) => v.id === route.id))
        ? route.id
        : (this.state.ui.kitVerdictId || verdicts.find((v) => v.id === 'genimages-studio')?.id || defaultVerdict?.id || null),
      brainSection: route.space === 'playbook' && PLAYBOOK_KINDS.includes(route.sub) ? route.sub : this.state.ui.brainSection,
    };

    ui.compiledKit = buildLocalDesignKit(normalized, ui);

    this.state = { ...this.state, loading: false, mutating: false, error: null, workspace: normalized, ui };
    this._emit();
  }

  applyRoute(hashStr) {
    const ws = this.state.workspace;
    if (!ws) return;
    const route = parseHash(hashStr);
    const patch = { activeSpace: route.space, sandboxModalOpen: false, sliceModalOpen: false, lightbox: null };
    if (route.space === 'studio') {
      const subj = ws.subjects.find((s) => s.id === route.id) || ws.subjects.find((s) => s.id === this.state.ui.selectedSubjectId) || ws.subjects[0];
      if (subj && subj.id !== this.state.ui.selectedSubjectId) {
        const flows = subj.facets?.flows?.human_surface?.flows || [];
        patch.selectedSubjectId = subj.id;
        patch.selectedBandId = null;
        patch.selectedControlId = null;
        patch.activeFlowId = flows[0]?.id || null;
        patch.activeFlowStep = 1;
      }
      if (route.sub && INSPECTOR_TABS.some((t) => t.id === route.sub)) patch.inspectorTab = route.sub;
    } else if (route.space === 'compiler') {
      if (route.id && ws.verdicts.some((v) => v.id === route.id)) {
        patch.kitMode = 'audit-transform';
        patch.kitVerdictId = route.id;
        patch.kitSelectedSliceIds = [];
      }
      patch.compiledKit = buildLocalDesignKit(ws, { ...this.state.ui, ...patch });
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
    const flows = subj.facets?.flows?.human_surface?.flows || [];
    this._patchUi({
      activeSpace: 'studio',
      selectedSubjectId: id,
      selectedBandId: null,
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
  setXrayOpacity(val) { this._patchUi({ xrayOpacity: Math.max(10, Math.min(85, Number(val) || 30)) }); }
  selectBand(bandId, controlId = null) {
    const toggleOff = !controlId && this.state.ui.selectedBandId === bandId;
    this._patchUi({
      selectedBandId: toggleOff ? null : bandId,
      selectedControlId: toggleOff ? null : controlId,
    });
  }
  setInspectorTab(tab) { if (INSPECTOR_TABS.some((t) => t.id === tab)) this._patchUi({ inspectorTab: tab }, { syncHash: true }); }
  setMobileStudioPane(pane) { this._patchUi({ mobileStudioPane: pane === 'inspector' ? 'inspector' : 'canvas' }); }
  selectFlow(flowId) { this._patchUi({ activeFlowId: flowId, activeFlowStep: 1 }); }
  selectFlowStep(order) { this._patchUi({ activeFlowStep: Number(order) || 1 }); }
  openSandboxModal() { this._patchUi({ sandboxModalOpen: true }); }
  closeSandboxModal() { this._patchUi({ sandboxModalOpen: false }); }
  openSliceModal() { this._patchUi({ sliceModalOpen: true }); }
  closeSliceModal() { this._patchUi({ sliceModalOpen: false }); }
  openAgentDrawer(tab = 'brief') { this._patchUi({ agentDrawerOpen: true, agentPayloadTab: tab }); }
  closeAgentDrawer() { this._patchUi({ agentDrawerOpen: false }); }
  setAgentPayloadTab(tab) { this._patchUi({ agentPayloadTab: tab }); }

  openCompilerForVerdict(verdictId) {
    const patch = {
      activeSpace: 'compiler',
      kitMode: 'audit-transform',
      kitVerdictId: verdictId || this.state.ui.kitVerdictId,
      kitSelectedSliceIds: [],
      kitShowRawMd: false,
    };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch, { syncHash: true, clearToast: true });
  }
  setKitMode(mode) {
    const patch = { kitMode: mode === 'greenfield' ? 'greenfield' : 'audit-transform', kitSelectedSliceIds: [] };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch, { syncHash: true });
  }
  setKitVerdict(verdictId) {
    const patch = { kitMode: 'audit-transform', kitVerdictId: verdictId, kitSelectedSliceIds: [] };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch, { syncHash: true });
  }
  setKitArchetype(archId) {
    const patch = { kitMode: 'greenfield', kitArchetypeId: archId, kitSelectedSliceIds: [] };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch, { syncHash: true });
  }
  setKitExpectation(expId) {
    const patch = { kitMode: 'greenfield', kitExpectationId: expId };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch);
  }
  setKitLensFilter(lens) { this._patchUi({ kitLensFilter: lens || 'all' }); }
  toggleKitSlice(sliceId) {
    const cur = this.state.ui.kitSelectedSliceIds || [];
    const next = cur.includes(sliceId) ? cur.filter((x) => x !== sliceId) : [...cur, sliceId];
    const patch = { kitSelectedSliceIds: next };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch);
  }
  clearKitSlices() {
    const patch = { kitSelectedSliceIds: [] };
    if (this.state.workspace) patch.compiledKit = buildLocalDesignKit(this.state.workspace, { ...this.state.ui, ...patch });
    this._patchUi(patch);
  }
  toggleKitRawMd() { this._patchUi({ kitShowRawMd: !this.state.ui.kitShowRawMd }); }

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
  setBrainRuleKind(kind) { this._patchUi({ brainRuleKind: kind }); }
  setBrainFilters(patch) { this._patchUi(patch); }
  clearBrainFilters() { this._patchUi({ brainSearch: '', brainArchFilter: '', brainRuleKind: 'all' }); }
  openLightbox(src, caption = '') { this._patchUi({ lightbox: { src, caption } }); }
  closeLightbox() { this._patchUi({ lightbox: null }); }
}

/* ===================== Pure ViewModel Selectors ===================== */

export function selectHeaderVM(state) {
  const c = state.workspace?.counts || {};
  return {
    activeSpace: state.ui.activeSpace,
    mode: state.mode,
    mutating: state.mutating,
    tabs: [
      { id: 'studio', label: '标杆解剖', shortLabel: '标杆', count: c.subjects || 0 },
      { id: 'compiler', label: '切片与装包', shortLabel: '装包', count: c.slices || 0 },
      { id: 'audits', label: '走查与整改', shortLabel: '走查', count: c.verdicts || 0 },
      { id: 'playbook', label: '评判大脑', shortLabel: '大脑', count: (c.anti_patterns || 0) + (c.upgrade_patterns || 0) },
    ],
  };
}

export function selectStudioVM(state) {
  const subjects = state.workspace?.subjects || [];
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
  const bands = (layoutH.root?.children || []).map((band, idx) => {
    // Filter out useless self-anchor links like #top-nav
    const meaningfulControls = (band.children || [])
      .map((ch) => ({
        ...ch,
        selected: ch.id === state.ui.selectedControlId,
        target: ch.interactions?.[0]?.target || '',
      }))
      .filter((ch) => ch.target !== `#${band.id}`);

    return {
      ...band,
      index: idx + 1,
      typeZh: PRIMITIVE_LABEL[band.type] || band.type,
      selected: band.id === state.ui.selectedBandId,
      controls: meaningfulControls,
      allControls: (band.children || []).map((ch) => ({ ...ch, selected: ch.id === state.ui.selectedControlId })),
    };
  });
  const selectedBand = bands.find((b) => b.selected) || null;
  const selectedControl = selectedBand?.allControls.find((c) => c.id === state.ui.selectedControlId) || null;

  // Color swatches supporting hex, rgb/rgba, lab, oklab (fixes Onlook missing dark surface!)
  const rawTokens = visualA.tokens || {};
  const seenColorLabel = new Set();
  const colorSwatches = [
    ...(visualH.summary_tokens?.surface_colors || []),
    ...(rawTokens.surface_colors || []),
    ...(rawTokens.text_colors || []),
  ]
    .map(formatColorToken)
    .filter((c) => {
      if (!c || seenColorLabel.has(c.label)) return false;
      seenColorLabel.add(c.label);
      return true;
    })
    .slice(0, 10);

  // Typography ramp with fallback to heading_px / body_px (fixes blank 排版阶梯标本!)
  const seenTypo = new Set();
  let typography = (rawTokens.typography || [])
    .filter((t) => {
      const key = `${t.tag}-${Math.round(Number(t.fontSize || 0))}-${t.fontWeight || ''}`;
      if (seenTypo.has(key)) return false;
      seenTypo.add(key);
      return true;
    })
    .slice(0, 6);
  if (!typography.length && visualH.summary_tokens) {
    const st = visualH.summary_tokens;
    if (st.heading_px) typography.push({ tag: 'H1 主标题', fontSize: st.heading_px, fontWeight: 600 });
    if (st.body_px) typography.push({ tag: 'Body 正文', fontSize: st.body_px, fontWeight: 400 });
  }

  const flows = flowsH.flows || [];
  const activeFlow = flows.find((fl) => fl.id === state.ui.activeFlowId) || flows[0] || null;

  const choreographyGroups = (motionH.choreography_groups || []).map((g) => ({
    ...g,
    displayName: humanizeAnimName(g.name),
  }));

  const humanizedDiffs = (motionA.style_diffs || []).map((d) => ({
    scrollLabel: `滚动 ${d.from_scrollY ?? 0} → ${d.to_scrollY ?? 0}px`,
    selector: d.selector || '区块',
    summary: humanizeStyleDiff(d.summary || Object.entries(d.changes || {}).map(([k, v]) => `${k} ${v.from} -> ${v.to}`).join('; ')),
  }));

  return {
    subjects: subjects.map((s) => ({
      id: s.id,
      name: s.name,
      domain: s.domain,
      active: s.id === active.id,
    })),
    xrayMode: state.ui.xrayMode,
    xrayOpacity: state.ui.xrayOpacity,
    inspectorTab: state.ui.inspectorTab,
    mobileStudioPane: state.ui.mobileStudioPane,
    sandboxModalOpen: state.ui.sandboxModalOpen,
    sliceModalOpen: state.ui.sliceModalOpen,
    allArchetypes: (state.workspace?.brain?.archetypes || []).map((a) => ({ id: a.id, name: a.name })),
    canMutate: state.canMutate,
    active: {
      id: active.id,
      name: active.name,
      domain: active.domain,
      url: active.url,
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
        animationsCount: motionH.animations_count || 0,
        reducedMotionCount: motionH.reduced_motion_rules_detected || 0,
        choreographyGroups,
        diffs: humanizedDiffs,
      },
      visual: {
        polarity: visualH.summary_tokens?.polarity === 'dark' ? '深色基底' : visualH.summary_tokens?.polarity === 'light' ? '浅色基底' : '—',
        fontFamilies: visualH.summary_tokens?.font_families || [],
        colorSwatches,
        typography,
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
  };
}

export function selectAuditsVM(state) {
  const ws = state.workspace;
  const verdicts = ws?.verdicts || [];
  const brain = ws?.brain || {};
  const dimMap = new Map((brain.dimensions || []).map((d) => [d.id, d]));
  const apMap = new Map((brain.anti_patterns || []).map((a) => [a.id, a]));
  const upMap = new Map((brain.upgrade_patterns || []).map((u) => [u.id, u]));

  const active = verdicts.find((v) => v.id === state.ui.selectedVerdictId) || verdicts[0] || null;
  const compare = verdicts.find((v) => v.id === state.ui.compareVerdictId && v.id !== active?.id) || verdicts.find((v) => v.id !== active?.id) || null;

  const items = verdicts.map((v) => ({
    id: v.id,
    target: v.target,
    score: v.computed?.weighted_score ?? 0,
    active: v.id === active?.id,
  }));

  if (!active) return { items, active: null, compareMode: false };

  const dimScoreMap = new Map((active.dimension_scores || []).map((d) => [d.id, d.score]));
  const dimensions = (active.dimension_scores || []).map((d) => ({
    ...d,
    name: dimMap.get(d.id)?.name || d.id,
    weight: active.weights?.[d.id] ?? 12,
    selected: state.ui.expandedDimId === d.id,
  }));
  const weakest3 = [...dimensions].sort((a, b) => a.score - b.score).slice(0, 3);
  const screenshots = active.evidence_artifacts?.screenshots || [];

  // Rank findings by severity (lowest dimension score first -> P0 / P1 / P2) and match plain Chinese rule title!
  const findings = (active.mediocrity_findings || [])
    .map((mf) => {
      const dimScore = dimScoreMap.get(mf.dimension) ?? 75;
      const severity = dimScore < 60 ? 'P0' : dimScore <= 74 ? 'P1' : 'P2';
      const linked = upMap.get(mf.upgrade_ref) || apMap.get(mf.upgrade_ref) || null;
      const matchedShot = screenshots.find((s) => (mf.evidence || '').includes(s.filename || '___')) || null;
      return {
        ...mf,
        severity,
        dimScore,
        dimName: dimMap.get(mf.dimension)?.name || mf.dimension,
        linkedKind: apMap.has(mf.upgrade_ref) ? 'AP' : 'UP',
        linkedTitle: linked?.title || mf.upgrade_ref || '',
        matchedShot,
      };
    })
    .sort((a, b) => a.dimScore - b.dimScore);

  const checks = active.expectation_checks || [];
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
      gapToBar: Number(((active.computed?.quality_bar ?? 85) - (active.computed?.weighted_score ?? 0)).toFixed(2)),
      weakest3,
      dimensions,
      findings,
      failingChecks: checks.filter((c) => !c.passed),
      passingChecks: checks.filter((c) => c.passed),
      screenshots,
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
  return {
    id,
    kind: isAP ? 'AP' : 'UP',
    item,
    studioRefs: subjects.slice(0, 3).map((s) => ({ id: s.id, name: s.name })),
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
  const verdicts = state.workspace?.verdicts || [];
  const dimMap = new Map((brain.dimensions || []).map((d) => [d.id, d.name]));

  const citeMap = new Map();
  for (const v of verdicts) {
    for (const mf of v.mediocrity_findings || []) {
      if (!mf.upgrade_ref) continue;
      if (!citeMap.has(mf.upgrade_ref)) citeMap.set(mf.upgrade_ref, []);
      const arr = citeMap.get(mf.upgrade_ref);
      if (!arr.some((x) => x.id === v.id)) arr.push({ id: v.id, target: v.target });
    }
  }

  const matchRule = (it) => {
    if (arch && !(it.archetypes || []).includes(arch)) return false;
    if (q) {
      const hay = `${it.id || ''} ${it.title || ''} ${it.observable_signal || ''} ${it.upgraded_expression || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const mergedRules = [
    ...(u.brainRuleKind === 'upgrade' ? [] : (brain.anti_patterns || []).filter(matchRule).map((a) => ({ ...a, kind: 'AP', citations: citeMap.get(a.id) || [] }))),
    ...(u.brainRuleKind === 'anti' ? [] : (brain.upgrade_patterns || []).filter(matchRule).map((up) => ({ ...up, kind: 'UP', citations: citeMap.get(up.id) || [] }))),
  ];

  // F5 FIX: read a.weights (NOT a.dimension_weights!) and compute top 2 dimensions inline!
  const archetypes = (brain.archetypes || []).map((a) => {
    const entries = Object.entries(a.weights || a.dimension_weights || {});
    const top2 = [...entries]
      .sort((x, y) => y[1] - x[1])
      .slice(0, 2)
      .map(([dId, w]) => `${dimMap.get(dId) || dId} ${w}%`)
      .join(' · ');
    return {
      ...a,
      top2,
      weightSegments: entries.map(([dId, w]) => ({
        id: dId,
        weight: w,
        color: LAYER_TONES[dId]?.color || '#52525B',
        layer: LAYER_TONES[dId]?.layer || '',
      })),
    };
  });

  return {
    section: u.brainSection,
    ruleKind: u.brainRuleKind,
    search: u.brainSearch,
    archFilter: arch,
    hasFilters: Boolean(q || arch || u.brainRuleKind !== 'all'),
    archetypes,
    presets: brain.presets || [],
    rules: mergedRules,
    calibrations: brain.calibrations || [],
    allArchetypes: brain.archetypes || [],
    counts: {
      archetypes: archetypes.length,
      rules: (brain.anti_patterns || []).length + (brain.upgrade_patterns || []).length,
      presets: (brain.presets || []).length,
      calibrations: (brain.calibrations || []).length,
    },
  };
}

function estimateTokens(text) {
  if (!text) return 0;
  let cjk = 0;
  for (const ch of text) {
    if (ch >= '\u4e00' && ch <= '\u9fff') cjk += 1;
  }
  const other = text.length - cjk;
  return Math.max(1, Math.ceil(cjk / 1.5 + other / 4.0));
}

function buildLocalDesignKit(ws, ui) {
  const brain = ws?.brain || {};
  const archMap = new Map((brain.archetypes || []).map((a) => [a.id, a]));
  const presetMap = new Map((brain.presets || []).map((p) => [p.id, p]));
  const apMap = new Map((brain.anti_patterns || []).map((a) => [a.id, a]));
  const upMap = new Map((brain.upgrade_patterns || []).map((u) => [u.id, u]));
  const dimMap = new Map((brain.dimensions || []).map((d) => [d.id, d]));

  const isAudit = ui.kitMode === 'audit-transform' && ui.kitVerdictId;
  const verdict = isAudit ? (ws.verdicts || []).find((v) => v.id === ui.kitVerdictId) : null;
  const archetypes = verdict?.archetypes?.length ? verdict.archetypes : [ui.kitArchetypeId || 'product-launch-site'];
  const expId = verdict?.expectation_id || ui.kitExpectationId || 'editorial-light-craft';
  const expectation = presetMap.get(expId) || (brain.presets || [])[0] || { id: expId, name: expId, aesthetic_direction: '', must_have_signals: [], hard_taboos: [] };
  const target = verdict ? verdict.target : archetypes.map((id) => archMap.get(id)?.name || id).join(' + ');

  const neededPatterns = new Set();
  const preferredLenses = new Set();
  const dimToLens = { D1: 'visual', D2: 'copy', D3: 'layout', D4: 'motion', D5: 'layout', D6: 'visual', D7: 'polish', D8: 'flows' };
  const diagnosis = [];
  if (verdict) {
    const scoreMap = new Map((verdict.dimension_scores || []).map((d) => [d.id, d.score]));
    for (const mf of verdict.mediocrity_findings || []) {
      const score = scoreMap.get(mf.dimension) ?? 75;
      if (mf.upgrade_ref) neededPatterns.add(mf.upgrade_ref);
      if (dimToLens[mf.dimension]) preferredLenses.add(dimToLens[mf.dimension]);
      diagnosis.push({
        severity: score < 60 ? 'P0' : score <= 74 ? 'P1' : 'P2',
        dimension: mf.dimension,
        dimension_name: dimMap.get(mf.dimension)?.name || mf.dimension,
        score,
        symptom: mf.symptom,
        upgrade_ref: mf.upgrade_ref || '',
        upgrade_title: (upMap.get(mf.upgrade_ref) || apMap.get(mf.upgrade_ref))?.title || mf.upgrade_ref || '',
      });
    }
    diagnosis.sort((a, b) => a.score - b.score);
  }

  const allSlices = ws.slices || [];
  let prescribed = [];
  if (ui.kitSelectedSliceIds?.length) {
    const byId = new Map(allSlices.map((s) => [s.id, s]));
    prescribed = ui.kitSelectedSliceIds.map((id) => byId.get(id)).filter(Boolean);
  } else {
    const scored = allSlices.map((sl) => {
      let sc = 0;
      for (const p of sl.solves_patterns || []) if (neededPatterns.has(p)) sc += 5;
      for (const a of sl.surface_archetypes || []) if (archetypes.includes(a)) sc += 2.5;
      if (preferredLenses.has(sl.lens)) sc += 1.5;
      sc -= Math.min(4, (sl.usage?.use_count || 0) * 0.85);
      return { sc, sl };
    }).sort((a, b) => b.sc - a.sc || a.sl.id.localeCompare(b.sl.id));
    const usedLenses = new Set();
    for (const { sl } of scored) {
      if (prescribed.length >= 3) break;
      if (!usedLenses.has(sl.lens)) {
        prescribed.push(sl);
        usedLenses.add(sl.lens);
      }
    }
    for (const { sl } of scored) {
      if (prescribed.length >= 3) break;
      if (!prescribed.includes(sl)) prescribed.push(sl);
    }
  }

  const upIds = [];
  const apIds = [];
  const pushRef = (ref) => {
    if (upMap.has(ref) && !upIds.includes(ref)) upIds.push(ref);
    else if (apMap.has(ref) && !apIds.includes(ref)) apIds.push(ref);
  };
  for (const r of neededPatterns) pushRef(r);
  for (const sl of prescribed) for (const r of sl.solves_patterns || []) pushRef(r);
  for (const aid of archetypes) {
    const arch = archMap.get(aid);
    for (const r of arch?.default_upgrades || []) pushRef(r);
    for (const r of arch?.mandatory_anti_patterns || []) pushRef(r);
  }

  const upgrade_patterns = upIds.slice(0, 6).map((id) => upMap.get(id));
  const anti_patterns = apIds.slice(0, 6).map((id) => apMap.get(id));
  const calibrations = (brain.calibrations || []).filter((c) => (c.archetypes || ['*']).includes('*') || (c.archetypes || []).some((a) => archetypes.includes(a))).slice(-6);

  const lines = [
    `# Implementation Design Kit · ${target}`,
    `- **模式**: ${verdict ? '走查整改升维 (Audit Transform)' : '新页面/新模块构建 (Greenfield)'}`,
    `- **目标原型**: ${archetypes.map((a) => `${archMap.get(a)?.name || a} (\`${a}\`)`).join(', ')}`,
    `- **审美与期望契约**: ${expectation.name} (\`${expectation.id}\`) — ${expectation.aesthetic_direction}`,
    verdict ? `- **当前基线**: \`${verdict.computed?.weighted_score} / 100\` → **目标达标线**: \`≥ ${verdict.computed?.quality_bar || 85}\`` : '',
    '',
    ...(diagnosis.length ? [
      '## 1. 必须消灭的短板（按严重度排序）',
      ...diagnosis.slice(0, 6).map((d) => `- **[${d.severity}] ${d.dimension} ${d.dimension_name} (${d.score}分)**: ${d.symptom}${d.upgrade_ref ? ` → 升维 \`${d.upgrade_ref}\` (${d.upgrade_title})` : ''}`),
      '',
    ] : []),
    `## ${diagnosis.length ? 2 : 1}. 处方级黄金切片（按图施工 · 严格去皮囊）`,
    ...prescribed.flatMap((sl, i) => [
      `### 切片 ${i + 1} · ${sl.title} (\`${sl.id}\` · 切面 \`${sl.lens}\` · 来源 \`${sl.subject_name || sl.subject_id}\`)`,
      `- **为何采用**: ${sl.why_golden}`,
      sl.transfer_recipe?.geometry ? `- **空间基准**: \`${sl.transfer_recipe.geometry}\`` : '',
      sl.transfer_recipe?.motion?.length ? `- **动效编排参数**: ${sl.transfer_recipe.motion.slice(0, 3).join('; ')}` : '',
      `- **DO NOT COPY 红线**: ${(sl.do_not_copy || []).join('；')}`,
      '',
    ]),
    `## ${diagnosis.length ? 3 : 2}. 用户期望红线（必须满足 / 严禁触碰）`,
    ...(expectation.must_have_signals || []).slice(0, 4).map((m) => `- **[MUST-HAVE \`${m.id}\`]** ${m.text}`),
    ...(expectation.hard_taboos || []).slice(0, 4).map((h) => `- **[HARD-TABOO \`${h.id}\`]** ${h.text}`),
    '',
    `## ${diagnosis.length ? 4 : 3}. 注入护栏（严格 Top-6 预算防稀释）`,
    ...upgrade_patterns.map((u) => `- \`${u.id}\` **${u.title}**: 弃用「${u.mediocre_default}」→ 改为「${u.upgraded_expression}」`),
    ...anti_patterns.map((a) => `- \`${a.id}\` **${a.title}**: ${a.fix_direction}`),
  ].filter((x) => x !== '');

  const markdown = `${lines.join('\n')}\n`;
  return {
    mode: verdict ? 'audit-transform' : 'greenfield',
    target,
    source_verdict_id: verdict?.id || null,
    baseline_score: verdict?.computed?.weighted_score ?? null,
    target_score_bar: verdict?.computed?.quality_bar || 85,
    archetypes,
    expectation,
    diagnosis_summary: diagnosis,
    prescribed_slices: prescribed,
    guardrails: { upgrade_patterns, anti_patterns },
    calibrations,
    estimated_tokens: estimateTokens(markdown),
    markdown,
  };
}

export function selectCompilerVM(state) {
  const ws = state.workspace;
  if (!ws) return null;
  const u = state.ui;
  const slices = ws.slices || [];
  const filteredSlices = u.kitLensFilter === 'all' ? slices : slices.filter((s) => s.lens === u.kitLensFilter);
  const kit = u.compiledKit || buildLocalDesignKit(ws, u);
  const prescribedIds = new Set((kit.prescribed_slices || []).map((s) => s.id));
  return {
    mode: u.kitMode,
    verdictId: u.kitVerdictId,
    archetypeId: u.kitArchetypeId,
    expectationId: u.kitExpectationId,
    lensFilter: u.kitLensFilter,
    customSelectedIds: u.kitSelectedSliceIds || [],
    showRawMd: u.kitShowRawMd,
    verdicts: (ws.verdicts || []).map((v) => ({ id: v.id, target: v.target, score: v.computed?.weighted_score ?? 0 })),
    archetypes: (ws.brain?.archetypes || []).map((a) => ({ id: a.id, name: a.name })),
    presets: (ws.brain?.presets || []).map((p) => ({ id: p.id, name: p.name })),
    slices: filteredSlices.map((s) => ({
      ...s,
      lensLabel: LENS_LABEL[s.lens] || s.lens,
      inKit: prescribedIds.has(s.id),
      explicitlyPinned: (u.kitSelectedSliceIds || []).includes(s.id),
    })),
    totalSlices: slices.length,
    kit,
    canMutate: state.canMutate,
    mutating: state.mutating,
  };
}
