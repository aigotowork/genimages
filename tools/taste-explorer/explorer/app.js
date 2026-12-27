/**
 * Taste Atelier v5 — Distilled & Quiet Pure Renderer
 * Fixes every P0/P1/P2 from impeccable dual-agent critique (Assessment A & B):
 * - F1/F2: Clean unobstructed 实景 default; zero overlapping inline pills
 * - F3: Mobile 画布 | 解剖 instant pane switch + >=44px touch targets
 * - F4: Humanized animation names & plain Chinese rule titles
 * - F5/F6: Rendered archetype weight bars + synthesized typography ramp
 * - F7/F10: Deleted redundant D1-D8 strip; priority P0/P1/P2 triage queue; clean Compare mode
 * - F8/F11: Page Outline at top of inspector; 4-tab Playbook; hidden search on empty state
 */

import { createAutoDataSource } from './datasource.js';
import {
  WorkspaceStore,
  XRAY_MODES,
  INSPECTOR_TABS,
  DIRECTION_LABEL,
  LENS_LABEL,
  selectHeaderVM,
  selectStudioVM,
  selectCompilerVM,
  selectAgentDrawerVM,
  selectAuditsVM,
  selectPatternDrawerVM,
  selectPlaybookVM,
} from './store.js';

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function copyToClipboard(text) {
  if (!text) return false;
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return Boolean(ok);
  } catch { return false; }
}

const ICON = {
  copy: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M11 3.5V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v6.5A1.5 1.5 0 0 0 3 11h.5" stroke="currentColor" stroke-width="1.4"/></svg>',
  code: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  expand: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  refresh: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.8h-2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};

function renderHeader(vm) {
  return `
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">T</span>
        <span class="brand-text">Taste Atelier</span>
      </div>
      <nav class="nav-tabs" role="tablist" aria-label="主工作空间">
        ${vm.tabs.map((t) => `
          <button type="button" role="tab" aria-selected="${t.id === vm.activeSpace}" class="nav-tab ${t.id === vm.activeSpace ? 'is-active' : ''}" data-action="set-space" data-space="${esc(t.id)}">
            <span class="nav-tab-full">${esc(t.label)}</span>
            <span class="nav-tab-short">${esc(t.shortLabel)}</span>
            <span class="tab-count">${esc(t.count)}</span>
          </button>`).join('')}
      </nav>
      <div class="topbar-right">
        <span class="mode-pill ${vm.mode === 'static' ? 'is-static' : ''}">
          <span class="mode-dot" aria-hidden="true"></span>
          <span>${vm.mode === 'static' ? '静态快照' : '本地服务'}</span>
        </span>
        <button type="button" class="btn btn-sm" data-action="rebuild" aria-label="刷新工作区数据" ${vm.mutating ? 'disabled' : ''}>
          ${ICON.refresh}<span>刷新</span>
        </button>
      </div>
    </header>`;
}

/* ===================== SPACE 1: Quiet 1:1 Dissection Studio ===================== */
function renderStudioSpace(vm) {
  if (!vm.active) return `<div class="empty-state"><h1>暂无标杆参考对象</h1><p>运行采集脚本后点击刷新。</p></div>`;
  const s = vm.active;
  const cw = s.canvas.width || 1440;
  const ch = s.canvas.height || 3600;
  const alpha = (vm.xrayOpacity / 100).toFixed(2);

  // F1 & F2 FIX: Zero colliding inline labels! Clean frames; badges only appear on hover/select.
  const bandsOverlayHtml = s.bands
    .map((band) => {
      const bb = band.bbox || { x: 0, y: 0, width: cw, height: 400 };
      const left = ((bb.x / cw) * 100).toFixed(3);
      const top = ((bb.y / ch) * 100).toFixed(3);
      const width = ((bb.width / cw) * 100).toFixed(3);
      const height = ((bb.height / ch) * 100).toFixed(3);

      const controlsHtml = (band.allControls || [])
        .filter((c) => c.bbox && bb.width > 0 && bb.height > 0)
        .map((c) => {
          const cb = c.bbox;
          const cl = (((cb.x - bb.x) / bb.width) * 100).toFixed(2);
          const ct = (((cb.y - bb.y) / bb.height) * 100).toFixed(2);
          const cwPct = ((cb.width / bb.width) * 100).toFixed(2);
          const chPct = ((cb.height / bb.height) * 100).toFixed(2);
          const firstTarget = c.interactions?.[0]?.target || '';
          return `<div class="xray-control ${c.selected ? 'is-selected' : ''}" style="left:${cl}%;top:${ct}%;width:${cwPct}%;height:${chPct}%;" data-action="select-control" data-band-id="${esc(band.id)}" data-control-id="${esc(c.id)}" title="${esc(c.label || c.type)}${firstTarget ? ` → ${firstTarget}` : ''}"></div>`;
        })
        .join('');

      return `
        <div class="xray-band ${band.selected ? 'is-selected' : ''}" id="band-el-${esc(band.id)}"
          style="left:${left}%;top:${top}%;width:${width}%;height:${height}%;"
          data-action="select-band" data-band-id="${esc(band.id)}">
          <span class="band-badge">${String(band.index).padStart(2, '0')} · ${esc(band.typeZh)} · ${Math.round(bb.width)}×${Math.round(bb.height)}</span>
          ${bb.height >= 90 ? `<span class="wf-block-caption">${String(band.index).padStart(2, '0')} · ${esc(band.label || band.typeZh)}</span>` : ''}
          ${controlsHtml}
        </div>`;
    })
    .join('');

  let inspContent = '';
  if (vm.inspectorTab === 'outline') {
    const sb = s.selectedBand;
    const sc = s.selectedControl;
    inspContent = `
      <div class="insp-section">
        <h2 class="insp-label">全页板块骨架 (${s.bands.length} 段 · ${cw}×${ch}px)</h2>
        <div class="band-mini-list">
          ${s.bands.map((b) => `
            <button type="button" class="band-mini-btn ${b.selected ? 'is-active' : ''}" data-action="jump-band" data-band-id="${esc(b.id)}">
              <span class="mono">${String(b.index).padStart(2, '0')}</span>
              <span class="band-mini-title">${esc(b.label || b.typeZh)}</span>
              <span class="band-mini-meta">${b.bbox ? `${Math.round(b.bbox.height)}px` : ''}</span>
            </button>`).join('')}
        </div>
      </div>
      ${
        sb
          ? `<div class="insp-section">
              <h2 class="insp-label">已选板块详情</h2>
              <div class="insp-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <strong>${esc(sb.label || sb.typeZh)}</strong>
                  <div class="toolbar-group">
                    <span class="pill pill-cobalt">${esc(sb.typeZh)}</span>
                    ${vm.canMutate ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-slice-modal">提取为黄金切片</button>` : ''}
                  </div>
                </div>
                ${sb.bbox ? `<div class="mono" style="font-size:12px;color:var(--ink-muted);">位置 y:${Math.round(sb.bbox.y)}px · 尺寸 ${Math.round(sb.bbox.width)}×${Math.round(sb.bbox.height)}px</div>` : ''}
                ${
                  sc
                    ? `<div style="padding:8px;border-radius:5px;background:var(--cobalt-soft);font-size:12.5px;">
                        <strong>控件：${esc(sc.label || sc.type)}</strong>
                        ${(sc.interactions || []).map((it) => `<div class="mono" style="color:var(--cobalt-ink);margin-top:2px;font-size:12px;">${esc(it.intent)} → ${esc(it.target)}</div>`).join('')}
                      </div>`
                    : ''
                }
                ${
                  sb.controls.length
                    ? `<div class="control-list">
                        ${sb.controls.map((c) => `<button type="button" class="control-row ${c.selected ? 'is-selected' : ''}" data-action="select-control" data-band-id="${esc(sb.id)}" data-control-id="${esc(c.id)}"><span>${esc(c.label || c.type)}</span><span class="control-target">→ ${esc(c.target || c.type)}</span></button>`).join('')}
                      </div>`
                    : ''
                }
              </div>
            </div>`
          : ''
      }
      <div class="insp-section">
        <h2 class="insp-label">标题公式与核心主张</h2>
        <div class="insp-card">
          ${s.copy.headline_formula ? `<div><strong>${esc(s.copy.headline_formula.pattern)}</strong><div style="color:var(--ink-secondary);margin-top:2px;">“${esc(s.copy.headline_formula.example)}”</div></div>` : ''}
          ${s.copy.value_claim?.primary_promise ? `<div style="font-size:13px;color:var(--ink-secondary);">${esc(s.copy.value_claim.primary_promise)}</div>` : ''}
        </div>
      </div>
      ${
        s.doNotCopy.length
          ? `<div class="insp-card is-redline">
              <strong style="font-size:12px;color:var(--crimson-ink);">禁抄红线 (DO NOT COPY)</strong>
              <ul style="margin:0;padding-left:18px;font-size:12.5px;">${s.doNotCopy.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
            </div>`
          : ''
      }`;
  } else if (vm.inspectorTab === 'motion') {
    const m = s.motion;
    inspContent = `
      <div class="insp-section">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <h2 class="insp-label">真实动效编排沙盒</h2>
          ${m.sandboxUrl ? `<button type="button" class="btn btn-sm" data-action="open-sandbox-modal">${ICON.expand}<span>放大全屏</span></button>` : ''}
        </div>
        ${m.sandboxUrl ? `<div class="sandbox-frame-wrap"><iframe class="sandbox-iframe" sandbox="allow-scripts" src="./${esc(m.sandboxUrl)}" title="${esc(s.name)} 动效编排沙盒"></iframe></div>` : '<div class="empty-state">暂无动效沙盒</div>'}
      </div>
      <div class="insp-section">
        <h2 class="insp-label">编排轨道 (${m.animationsCount} 实例 · ${m.reducedMotionCount} 条减动效)</h2>
        <div class="choreo-chips">
          ${m.choreographyGroups.slice(0, 8).map((g) => `<span class="choreo-chip">${esc(g.displayName)} ×${esc(g.count)} · ${esc(g.duration_ms)}ms${g.stagger_ms ? ` · +${esc(g.stagger_ms)}ms` : ''}</span>`).join('')}
        </div>
      </div>
      ${
        m.diffs.length
          ? `<div class="insp-section"><h2 class="insp-label">滚动空间变化</h2><div class="diff-list">${m.diffs.map((d) => `<div class="diff-item"><div class="mono" style="font-size:12px;color:var(--cobalt-ink);">${esc(d.scrollLabel)} · ${esc(d.selector)}</div><div style="margin-top:2px;color:var(--ink-secondary);">${esc(d.summary)}</div></div>`).join('')}</div></div>`
          : ''
      }`;
  } else {
    const vis = s.visual;
    inspContent = `
      <div class="insp-section">
        <h2 class="insp-label">色彩与材质 (${esc(vis.polarity)})</h2>
        <div class="swatch-grid">${vis.colorSwatches.map((c) => `<span class="swatch-chip"><span class="swatch-dot" style="background:${esc(c.raw)};"></span><span>${esc(c.label)}</span></span>`).join('')}</div>
        ${vis.fontFamilies.length ? `<div style="font-size:13px;color:var(--ink-secondary);">字体：<strong>${esc(vis.fontFamilies.join(' / '))}</strong></div>` : ''}
      </div>
      ${
        vis.typography.length
          ? `<div class="insp-section"><h2 class="insp-label">排版字号阶梯</h2><div class="typo-list">${vis.typography.map((t) => `<div class="typo-row"><span style="font-weight:600;">${esc(t.tag)}</span><span class="typo-meta">${Math.round(Number(t.fontSize || 14))}px / ${esc(t.fontWeight || 400)}</span></div>`).join('')}</div></div>`
          : ''
      }
      <div class="insp-section">
        <h2 class="insp-label">页面流程 (${s.flows.length})</h2>
        ${s.flows.length > 1 ? `<div class="seg-control">${s.flows.map((fl) => `<button type="button" class="seg-btn ${fl.active ? 'is-active' : ''}" data-action="select-flow" data-flow-id="${esc(fl.id)}">${esc(fl.kindLabel)}</button>`).join('')}</div>` : ''}
        ${s.activeFlow ? `<div style="display:flex;flex-direction:column;gap:6px;">${(s.activeFlow.steps || []).slice(0, 10).map((st) => `<button type="button" class="flow-step-btn ${st.order === s.activeFlowStep ? 'is-active' : ''}" data-action="select-flow-step" data-order="${esc(st.order)}" data-pct="${esc(st.page_pct ?? 0)}"><div style="display:flex;justify-content:space-between;gap:8px;width:100%;"><strong style="font-size:13px;">${String(st.order).padStart(2, '0')} · ${esc(st.heading || st.label || st.role || 'Section')}</strong><span class="mono" style="font-size:12px;color:var(--ink-muted);">${esc(st.page_pct ?? 0)}%</span></div></button>`).join('')}</div>` : ''}
      </div>`;
  }

  return `
    <div class="studio-toolbar">
      <div class="toolbar-group">
        <h1 class="sr-only">${esc(s.name)} 1:1 设计解剖</h1>
        <div class="subject-pills" role="tablist" aria-label="切换标杆网站">
          ${vm.subjects.map((it) => `<button type="button" role="tab" aria-selected="${it.active}" class="subject-pill ${it.active ? 'is-active' : ''}" data-action="select-subject" data-id="${esc(it.id)}">${esc(it.name)}</button>`).join('')}
        </div>
        <select class="subject-select-mobile" data-action="select-subject-dropdown" aria-label="选择标杆网站">
          ${vm.subjects.map((it) => `<option value="${esc(it.id)}" ${it.active ? 'selected' : ''}>${esc(it.name)} (${esc(it.domain)})</option>`).join('')}
        </select>
      </div>
      <div class="toolbar-group">
        <div class="seg-control" role="group" aria-label="透视模式">
          ${XRAY_MODES.map((m) => `<button type="button" aria-pressed="${vm.xrayMode === m.id}" class="seg-btn ${vm.xrayMode === m.id ? 'is-active' : ''}" data-action="set-xray-mode" data-mode="${esc(m.id)}">${esc(m.label)}</button>`).join('')}
        </div>
        ${vm.xrayMode === 'xray' ? `<label class="opacity-control"><span>叠层</span><input type="range" min="10" max="85" value="${esc(vm.xrayOpacity)}" data-action="set-xray-opacity" aria-label="灰屏叠层透明度" /><span class="mono">${esc(vm.xrayOpacity)}%</span></label>` : ''}
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm" data-action="open-agent-drawer">${ICON.code}<span>源码与 Brief</span></button>
        <button type="button" class="btn btn-primary btn-sm" data-action="copy-subject-brief">${ICON.copy}<span>复制给 Agent</span></button>
      </div>
      <div class="mobile-pane-switch" role="tablist" aria-label="移动端视图切换">
        <button type="button" role="tab" aria-selected="${vm.mobileStudioPane === 'canvas'}" class="seg-btn ${vm.mobileStudioPane === 'canvas' ? 'is-active' : ''}" data-action="set-mobile-pane" data-pane="canvas">1:1 画布</button>
        <button type="button" role="tab" aria-selected="${vm.mobileStudioPane === 'inspector'}" class="seg-btn ${vm.mobileStudioPane === 'inspector' ? 'is-active' : ''}" data-action="set-mobile-pane" data-pane="inspector">解剖详情</button>
      </div>
    </div>

    <div class="studio-split pane-${esc(vm.mobileStudioPane)}">
      <section class="canvas-frame" aria-label="1:1 长图叠层画布">
        <div class="canvas-scroll" id="xrayCanvasScroll" role="region" tabindex="0" aria-label="1:1 长图叠层滚动区">
          <div class="xray-stage mode-${esc(vm.xrayMode)}" style="aspect-ratio:${cw}/${ch};--xray-alpha:${alpha};">
            ${s.canvas.full_image_url ? `<img class="xray-base-img" src="./${esc(s.canvas.full_image_url)}" alt="" />` : ''}
            <div class="xray-overlay">${bandsOverlayHtml}</div>
          </div>
        </div>
      </section>
      <aside class="inspector-panel" aria-label="上下文板块检查器">
        <div class="inspector-tabs" role="tablist">
          ${INSPECTOR_TABS.map((t) => `<button type="button" role="tab" aria-selected="${vm.inspectorTab === t.id}" class="inspector-tab ${vm.inspectorTab === t.id ? 'is-active' : ''}" data-action="set-inspector-tab" data-inspector-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}
        </div>
        <div class="inspector-body">${inspContent}</div>
      </aside>
    </div>`;
}

/* ===================== SPACE 2: Golden Slices & Design Kit Compiler ===================== */
function renderCompilerSpace(vm) {
  if (!vm) return `<div class="empty-state"><h1>正在准备编译器…</h1></div>`;
  const kit = vm.kit;
  const tokenTone = kit.estimated_tokens <= 2200 ? 'emerald' : kit.estimated_tokens <= 3000 ? 'cobalt' : 'amber';
  const lensTabs = [
    { id: 'all', label: `全部 (${vm.totalSlices})` },
    ...Object.entries(LENS_LABEL).map(([id, label]) => ({ id, label })),
  ];

  return `
    <div class="compiler-toolbar">
      <div class="toolbar-group">
        <h1 class="page-h1">切片与装包编译器</h1>
        <div class="seg-control" role="group" aria-label="装包模式">
          <button type="button" class="seg-btn ${vm.mode === 'audit-transform' ? 'is-active' : ''}" data-action="set-kit-mode" data-mode="audit-transform">走查整改升维</button>
          <button type="button" class="seg-btn ${vm.mode === 'greenfield' ? 'is-active' : ''}" data-action="set-kit-mode" data-mode="greenfield">新页面构建</button>
        </div>
      </div>
      <div class="toolbar-group">
        ${
          vm.mode === 'audit-transform'
            ? `<select class="field-select compiler-select" data-action="select-kit-verdict" aria-label="选择走查对象">
                ${vm.verdicts.map((v) => `<option value="${esc(v.id)}" ${v.id === vm.verdictId ? 'selected' : ''}>${esc(v.score)}分 · ${esc(v.target)}</option>`).join('')}
              </select>`
            : `<select class="field-select compiler-select" data-action="select-kit-archetype" aria-label="选择目标原型">
                ${vm.archetypes.map((a) => `<option value="${esc(a.id)}" ${a.id === vm.archetypeId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
              </select>
              <select class="field-select compiler-select" data-action="select-kit-expectation" aria-label="选择审美契约">
                ${vm.presets.map((p) => `<option value="${esc(p.id)}" ${p.id === vm.expectationId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
              </select>`
        }
      </div>
    </div>

    <div class="compiler-split">
      <section class="slice-pool-panel" aria-label="黄金切片池">
        <div class="panel-head-row">
          <h2 class="insp-label">黄金切片池（点选可固定或替换处方）</h2>
          ${vm.customSelectedIds.length ? `<button type="button" class="btn btn-sm" data-action="clear-kit-slices">恢复自动正交处方</button>` : `<span class="pill pill-muted">自动正交匹配中</span>`}
        </div>
        <div class="lens-filter-bar">
          ${lensTabs.map((t) => `<button type="button" class="seg-btn ${vm.lensFilter === t.id ? 'is-active' : ''}" data-action="set-kit-lens" data-lens="${esc(t.id)}">${esc(t.label)}</button>`).join('')}
        </div>
        <div class="slice-grid">
          ${
            vm.slices.length
              ? vm.slices.map((sl) => `
                  <article class="slice-card ${sl.inKit ? 'is-selected' : ''}">
                    ${sl.crop_url ? `<button type="button" class="slice-thumb-btn" aria-label="放大预览 ${esc(sl.title)}" data-action="open-lightbox" data-src="./${esc(sl.crop_url)}" data-caption="${esc(sl.title)} · ${esc(sl.subject_name || sl.subject_id)}"><img src="./${esc(sl.crop_url)}" alt="" loading="lazy" /></button>` : ''}
                    <div class="slice-body">
                      <div class="slice-meta-row">
                        <span class="pill pill-cobalt">${esc(sl.lensLabel)}</span>
                        <span class="mono" style="font-size:12px;color:var(--ink-muted);">${esc(sl.subject_name || sl.subject_id)} · 已用 ${sl.usage?.use_count || 0} 次</span>
                      </div>
                      <strong style="font-size:14px;">${esc(sl.title)}</strong>
                      <p class="slice-desc">${esc(sl.why_golden)}</p>
                      <div class="slice-redline">禁抄：${esc((sl.do_not_copy || [])[0] || '原品牌文案与配色')}</div>
                      <div class="slice-actions">
                        <button type="button" class="btn btn-sm ${sl.inKit ? 'btn-primary' : ''}" data-action="toggle-kit-slice" data-id="${esc(sl.id)}">${sl.explicitlyPinned ? '已固定（点击取消）' : sl.inKit ? '已入选 · 点击固定' : '加入实现包'}</button>
                        <button type="button" class="btn btn-sm" data-action="jump-studio" data-id="${esc(sl.subject_id)}">原站解剖 →</button>
                      </div>
                    </div>
                  </article>`).join('')
              : `<div class="empty-state"><p>该切面暂无黄金切片。可在「标杆解剖」选中板块后一键提取。</p></div>`
          }
        </div>
      </section>

      <aside class="kit-preview-panel" aria-label="Implementation Design Kit 预览">
        <div class="kit-head">
          <div>
            <div class="toolbar-group" style="margin-bottom:4px;">
              <span class="pill pill-${tokenTone} mono">~${esc(kit.estimated_tokens)} tokens</span>
              ${kit.baseline_score !== null && kit.baseline_score !== undefined ? `<span class="pill pill-amber mono">${esc(kit.baseline_score)} → ≥${esc(kit.target_score_bar)}</span>` : `<span class="pill pill-emerald mono">目标 ≥${esc(kit.target_score_bar)}</span>`}
            </div>
            <strong style="font-size:16px;">${esc(kit.target)}</strong>
          </div>
          <div class="toolbar-group">
            <button type="button" class="btn btn-primary btn-sm" data-action="copy-compiled-kit">${ICON.copy}<span>复制给编码 Agent</span></button>
            ${vm.canMutate ? `<button type="button" class="btn btn-sm" data-action="commit-kit-usage" ${vm.mutating ? 'disabled' : ''}>采纳并计入冷却</button>` : ''}
          </div>
        </div>

        <div class="kit-body">
          ${
            kit.diagnosis_summary?.length
              ? `<div class="insp-section">
                  <h2 class="insp-label">待消灭短板 (${kit.diagnosis_summary.length})</h2>
                  <div class="kit-compact-list">
                    ${kit.diagnosis_summary.slice(0, 5).map((d) => `<div class="kit-compact-row"><span class="pill pill-${d.severity === 'P0' ? 'crimson' : d.severity === 'P1' ? 'amber' : 'muted'} mono">${esc(d.severity)}</span><span>${esc(d.symptom)}</span></div>`).join('')}
                  </div>
                </div>`
              : ''
          }

          <div class="insp-section">
            <h2 class="insp-label">本次处方切片 (${(kit.prescribed_slices || []).length} 项 · 正交组合)</h2>
            <div class="kit-compact-list">
              ${(kit.prescribed_slices || []).map((sl, idx) => `
                <div class="kit-slice-row">
                  <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                    <strong>${idx + 1}. ${esc(sl.title)}</strong>
                    <span class="pill pill-cobalt">${esc(LENS_LABEL[sl.lens] || sl.lens)}</span>
                  </div>
                  <div class="mono" style="font-size:12px;color:var(--ink-muted);margin-top:2px;">${esc(sl.transfer_recipe?.geometry || '')}</div>
                </div>`).join('')}
            </div>
          </div>

          <div class="insp-section">
            <h2 class="insp-label">注入护栏 (Top-6 预算 · ${kit.guardrails.upgrade_patterns.length} 升维 / ${kit.guardrails.anti_patterns.length} 反模式)</h2>
            <div class="choreo-chips">
              ${kit.guardrails.upgrade_patterns.map((u) => `<button type="button" class="pattern-chip" data-action="open-pattern" data-id="${esc(u.id)}">${esc(u.title)}</button>`).join('')}
              ${kit.guardrails.anti_patterns.map((a) => `<button type="button" class="pattern-chip is-ap" data-action="open-pattern" data-id="${esc(a.id)}">${esc(a.title)}</button>`).join('')}
            </div>
          </div>

          <div class="insp-section">
            <button type="button" class="btn btn-sm" data-action="toggle-kit-raw">${ICON.code}<span>${vm.showRawMd ? '收起原始 Markdown 契约' : '查看原始 Markdown 契约'}</span></button>
            ${vm.showRawMd ? `<pre class="code-block">${esc(kit.markdown)}</pre>` : ''}
          </div>
        </div>
      </aside>
    </div>`;
}

function renderSliceModal(studioVM) {
  if (!studioVM?.sliceModalOpen || !studioVM.active?.selectedBand) return '';
  const s = studioVM.active;
  const sb = s.selectedBand;
  return `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="提取黄金切片" data-action="close-slice-modal">
      <div class="modal-content slice-modal-box" data-stop-prop="true">
        <div class="drawer-head">
          <strong>从 ${esc(s.name)} 提取 1:1 黄金切片</strong>
          <button type="button" class="btn btn-sm" data-action="close-slice-modal" aria-label="关闭">${ICON.close}</button>
        </div>
        <form class="slice-form" data-form="extract-slice">
          <div class="mono" style="font-size:12px;color:var(--ink-muted);">锚定板块：${esc(sb.id)} (${esc(sb.typeZh)} · ${Math.round(sb.bbox?.width || 0)}×${Math.round(sb.bbox?.height || 0)}px)</div>
          <label class="field-label">切片名称（跨项目复用标题）<input type="text" name="title" required class="field-input" value="${esc(sb.label || sb.typeZh)}" /></label>
          <div class="calibrate-grid">
            <label class="field-label">核心参考切面<select name="lens" class="field-select">${Object.entries(LENS_LABEL).map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join('')}</select></label>
            <label class="field-label">适用场景原型<select name="archetype" class="field-select">${studioVM.allArchetypes.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
            <label class="field-label">关联升维/反模式 ID（可选）<input type="text" name="solves" class="field-input" placeholder="如 UP-SPLIT-COMPARE" /></label>
          </div>
          <label class="field-label">为什么它是黄金切片（解决了什么平庸问题）<textarea name="why_golden" required class="field-textarea" placeholder="说明它的空间比例、动效节奏或表达手法为何值得复刻…"></textarea></label>
          <label class="field-label">禁抄红线 (DO NOT COPY)<input type="text" name="do_not_copy" class="field-input" value="${esc((s.doNotCopy || [])[0] || '严禁照搬原品牌文案与配色皮肤')}" /></label>
          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="button" class="btn btn-sm" data-action="close-slice-modal">取消</button>
            <button type="submit" class="btn btn-primary btn-sm">1:1 裁图并入库</button>
          </div>
        </form>
      </div>
    </div>`;
}

/* ===================== SPACE 3: Decision-First Audit Triage ===================== */
function renderAuditsSpace(vm) {
  if (!vm.active) return `<div class="empty-state"><h1>暂无走查裁决</h1><p>运行评判引擎后点击刷新。</p></div>`;
  const v = vm.active;
  const scoreColor = v.computed.weighted_score < 60 ? 'var(--crimson-ink)' : v.computed.weighted_score < v.computed.quality_bar ? 'var(--amber-ink)' : 'var(--emerald-ink)';

  const topBar = `
    <div class="audit-strip">
      <div class="toolbar-group">
        <div class="subject-pills">
          ${vm.items.map((it) => `<button type="button" class="subject-pill ${it.active ? 'is-active' : ''}" data-action="select-verdict" data-id="${esc(it.id)}"><span class="mono">${esc(it.score)}</span><span>${esc(it.target)}</span></button>`).join('')}
        </div>
        <select class="subject-select-mobile" data-action="select-verdict-dropdown" aria-label="选择走查对象">
          ${vm.items.map((it) => `<option value="${esc(it.id)}" ${it.active ? 'selected' : ''}>${esc(it.score)} · ${esc(it.target)}</option>`).join('')}
        </select>
      </div>
      ${vm.canCompare ? `<button type="button" class="btn btn-sm ${vm.compareMode ? 'btn-primary' : ''}" data-action="toggle-compare">${vm.compareMode ? '返回单页整改' : '并排对比'}</button>` : ''}
    </div>`;

  // F10 FIX: Compare mode REPLACES single-audit body cleanly instead of stacking above it!
  if (vm.compareMode && vm.compareTarget) {
    return `${topBar}
      <section class="audit-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <h1 class="page-h1">双版本八维并排对比</h1>
          <div class="toolbar-group">
            ${vm.items.filter((i) => i.id !== v.id).map((i) => `<button type="button" class="btn btn-sm ${i.id === vm.compareTarget.id ? 'btn-primary' : ''}" data-action="select-compare-verdict" data-id="${esc(i.id)}">对比 ${esc(i.target)}</button>`).join('')}
          </div>
        </div>
        <table class="compare-table">
          <thead><tr><th>维度</th><th>${esc(v.target)} (${esc(v.computed.weighted_score)})</th><th>${esc(vm.compareTarget.target)} (${esc(vm.compareTarget.computed.weighted_score)})</th><th>涨跌</th></tr></thead>
          <tbody>
            ${vm.compareRows.map((r) => `<tr><td><span class="mono" style="color:var(--ink-muted);margin-right:6px;">${esc(r.id)}</span>${esc(r.name)}</td><td class="mono">${r.left}</td><td class="mono">${r.right}</td><td class="mono" style="font-weight:600;color:${r.delta > 0 ? 'var(--emerald-ink)' : r.delta < 0 ? 'var(--crimson-ink)' : 'var(--ink-muted)'};">${r.delta > 0 ? '+' : ''}${r.delta}</td></tr>`).join('')}
          </tbody>
        </table>
      </section>`;
  }

  return `${topBar}
    <article class="audit-card">
      <div class="audit-hero">
        <div>
          <div class="toolbar-group" style="margin-bottom:6px;">
            <span class="pill pill-${esc(v.status.tone)}">${esc(v.status.label)}</span>
            ${v.gapToBar > 0 ? `<span class="pill pill-muted">距 85 达标差 ${v.gapToBar} 分</span>` : ''}
          </div>
          <h1 class="page-h1">${esc(v.target)}</h1>
          <div style="margin-top:6px;font-size:13px;color:var(--ink-secondary);">
            短板聚焦：${v.weakest3.map((d) => `<strong>${esc(d.name)} ${d.score}</strong>`).join(' · ')}
          </div>
        </div>
        <div class="toolbar-group">
          <span class="big-score" style="color:${scoreColor};">${esc(v.computed.weighted_score)}</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="open-compiler-for-verdict" data-id="${esc(v.id)}">一键装包改造 →</button>
          <button type="button" class="btn btn-sm" data-action="copy-audit-brief">${ICON.copy}<span>复制整改 Brief</span></button>
          <button type="button" class="btn btn-sm" data-action="open-calibrate" data-dim="${esc(v.weakest3[0]?.id || 'D3')}">校准分歧</button>
        </div>
      </div>

      ${
        vm.calibrateOpen
          ? `<form class="calibrate-form" data-form="calibrate">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h2 class="insp-label" style="color:var(--cobalt-ink);">记录人机审美分歧校准</h2>
                <button type="button" class="btn btn-sm" data-action="close-calibrate">收起</button>
              </div>
              <div class="calibrate-grid">
                <label class="field-label">维度<select name="dimension" class="field-select">${v.dimensions.map((d) => `<option value="${esc(d.id)}" ${d.id === vm.calibrateDim ? 'selected' : ''}>${esc(d.id)} ${esc(d.name)} (${d.score}分)</option>`).join('')}</select></label>
                <label class="field-label">分歧方向<select name="direction" class="field-select"><option value="overestimate">Agent 高估了</option><option value="underestimate">Agent 低估了</option><option value="misclassified">归类有误</option></select></label>
                <label class="field-label">期望目标分 (可选)<input type="number" name="targetScore" min="0" max="100" placeholder="例如 86" class="field-input" /></label>
              </div>
              <label class="field-label">你的真实判断依据<textarea name="note" required class="field-textarea" placeholder="写明为何认为打分偏高/偏低…"></textarea></label>
              <div style="display:flex;justify-content:flex-end;gap:8px;"><button type="button" class="btn btn-sm" data-action="close-calibrate">取消</button><button type="submit" class="btn btn-primary btn-sm">保存校准</button></div>
            </form>`
          : ''
      }

      <div>
        <h2 class="insp-label" style="margin-bottom:10px;">优先整改队列（按严重度排序 · ${v.findings.length} 项）</h2>
        ${
          v.findings.length
            ? `<div class="triage-list">
                ${v.findings.map((mf) => `
                  <div class="triage-item">
                    <div class="triage-head">
                      <div class="toolbar-group">
                        <span class="pill pill-${mf.severity === 'P0' ? 'crimson' : mf.severity === 'P1' ? 'amber' : 'muted'} mono">${mf.severity}</span>
                        <span style="font-size:12.5px;color:var(--ink-muted);">${esc(mf.dimName)} (${mf.dimScore}分)</span>
                      </div>
                      <div class="toolbar-group">
                        ${mf.matchedShot ? `<button type="button" class="btn btn-sm" data-action="open-lightbox" data-src="./${esc(mf.matchedShot.media_url)}" data-caption="${esc(v.target)} · ${esc(mf.matchedShot.label)}">查看证据图</button>` : ''}
                        ${mf.upgrade_ref ? `<button type="button" class="pattern-chip ${mf.linkedKind === 'AP' ? 'is-ap' : ''}" data-action="open-pattern" data-id="${esc(mf.upgrade_ref)}">${esc(mf.linkedTitle)}</button>` : ''}
                      </div>
                    </div>
                    <strong style="font-size:14px;">${esc(mf.symptom)}</strong>
                    <details class="triage-evidence"><summary>展开实测技术证据</summary><div style="margin-top:6px;">${esc(mf.evidence)}</div></details>
                  </div>`).join('')}
              </div>`
            : '<p style="color:var(--ink-muted);">无 60–79 分平庸项。</p>'
        }
      </div>

      <div>
        <h2 class="insp-label" style="margin-bottom:8px;">八维加权明细（点击行展开完整依据）</h2>
        <div class="dim-chart">
          ${v.dimensions.map((d) => `
            <div class="dim-row-wrap">
              <div class="dim-row ${d.selected ? 'is-selected' : ''}">
                <button type="button" class="dim-row-trigger" data-action="toggle-dim" data-dim="${esc(d.id)}" aria-expanded="${d.selected}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span class="mono" style="color:var(--ink-muted);margin-right:6px;">${esc(d.id)}</span>${esc(d.name)}</span>
                  <span class="dim-track-wrap">
                    <span class="dim-track"><span class="dim-fill tone-${esc(d.band)}" style="width:${d.score}%;"></span></span>
                    <span class="dim-qbar" style="left:${v.computed.quality_bar}%;"></span>
                  </span>
                  <span class="mono" style="text-align:right;"><strong>${d.score}</strong> <span style="color:var(--ink-muted);font-size:12px;">${d.weight}%</span></span>
                </button>
                <button type="button" class="btn btn-sm" data-action="open-calibrate" data-dim="${esc(d.id)}">校准</button>
              </div>
              ${d.selected ? `<div class="dim-detail"><div><strong>实测证据：</strong>${esc(d.evidence)}</div><div><strong>差距/签名：</strong>${esc(d.gap_or_signature)}</div></div>` : ''}
            </div>`).join('')}
        </div>
      </div>

      ${
        v.screenshots.length
          ? `<div>
              <h2 class="insp-label" style="margin-bottom:10px;">实拍证据画廊 (${v.screenshots.length})</h2>
              <div class="gallery-strip">
                ${v.screenshots.map((s) => `<button type="button" class="shot-tile" data-action="open-lightbox" data-src="./${esc(s.media_url)}" data-caption="${esc(v.target)} · ${esc(s.label)}"><div class="shot-frame"><img src="./${esc(s.media_url)}" alt="" loading="lazy" /></div><div class="shot-cap">${esc(s.label)}</div></button>`).join('')}
              </div>
            </div>`
          : ''
      }

      ${
        v.failingChecks.length || v.passingChecks.length
          ? `<div>
              <h2 class="insp-label" style="margin-bottom:8px;">用户期望契约 (${v.passingChecks.length}/${v.passingChecks.length + v.failingChecks.length} 通过)</h2>
              ${v.failingChecks.map((c) => `<div style="padding:8px 12px;border:1px solid rgba(220,38,38,0.28);border-radius:6px;background:var(--crimson-soft);margin-bottom:6px;font-size:13px;"><strong class="mono">${esc(c.clause_id)}</strong> ${esc(c.evidence)}</div>`).join('')}
              ${v.passingChecks.length ? `<details class="checks-details"><summary><span>✓ ${v.passingChecks.length} 项期望契约已通过</span><span style="color:var(--ink-muted);font-size:12px;">展开核对</span></summary><div style="margin-top:8px;display:grid;gap:6px;">${v.passingChecks.map((c) => `<div style="font-size:12.5px;color:var(--ink-secondary);"><strong class="mono" style="color:var(--emerald-ink);">${esc(c.clause_id)}</strong> · ${esc(c.evidence)}</div>`).join('')}</div></details>` : ''}
            </div>`
          : ''
      }
    </article>`;
}

/* ===================== SPACE 3: Playbook (<= 4 Tabs!) ===================== */
function renderPlaybookSpace(vm) {
  const tabs = [
    { id: 'archetypes', label: `场景原型 (${vm.counts.archetypes})` },
    { id: 'rules', label: `评判规则 (${vm.counts.rules})` },
    { id: 'presets', label: `期望契约 (${vm.counts.presets})` },
    { id: 'calibrations', label: `人类校准 (${vm.counts.calibrations})` },
  ];

  let body = '';
  if (vm.section === 'archetypes') {
    body = vm.archetypes.map((a) => `
      <div class="arch-row">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;">
          <div><strong>${esc(a.name)}</strong> <span style="font-size:12px;color:var(--ink-muted);">主权重：${esc(a.top2)}</span></div>
          <span class="pill pill-muted">${esc(a.density_target || '')}</span>
        </div>
        <div style="font-size:13px;color:var(--ink-secondary);">${esc(a.primary_user_job)}</div>
        <div class="weight-bar">${a.weightSegments.map((seg) => `<span class="weight-seg" style="width:${seg.weight}%;background:${seg.color};" title="${seg.id} ${seg.layer}: ${seg.weight}%"></span>`).join('')}</div>
      </div>`).join('');
  } else if (vm.section === 'rules') {
    body = vm.rules.length
      ? vm.rules.map((r) => `
          <div class="arch-row">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <button type="button" class="pattern-chip ${r.kind === 'AP' ? 'is-ap' : ''}" data-action="open-pattern" data-id="${esc(r.id)}">${r.kind === 'AP' ? '反模式' : '升维'} · ${esc(r.title)}</button>
              <div class="toolbar-group">${r.citations.map((c) => `<button type="button" class="btn btn-sm" data-action="select-verdict" data-id="${esc(c.id)}">引用：${esc(c.target)}</button>`).join('')}</div>
            </div>
            ${r.kind === 'AP' ? `<div style="font-size:13px;color:var(--ink-secondary);">${esc(r.observable_signal)}</div>` : `<div class="compare-pair"><div class="compare-box"><strong>平庸默认</strong><div style="margin-top:4px;color:var(--ink-secondary);">${esc(r.mediocre_default)}</div></div><div class="compare-box is-upgraded"><strong>升维表达</strong><div style="margin-top:4px;">${esc(r.upgraded_expression)}</div></div></div>`}
          </div>`).join('')
      : `<div class="empty-state"><p>无匹配评判规则。</p><button type="button" class="btn btn-sm" data-action="clear-brain-filters">清空筛选</button></div>`;
  } else if (vm.section === 'presets') {
    body = vm.presets.map((p) => `<div class="arch-row"><strong>${esc(p.name)}</strong><div style="font-size:13px;color:var(--ink-secondary);">${esc(p.aesthetic_direction)}</div></div>`).join('');
  } else {
    body = vm.calibrations.length
      ? vm.calibrations.map((c) => `<div class="arch-row"><strong>${esc(c.dimension)} · ${esc(DIRECTION_LABEL[c.direction] || c.direction)}</strong><div>${esc(c.note)}</div></div>`).join('')
      : `<div class="empty-state"><p>尚无人机审美分歧校准记录。</p><button type="button" class="btn btn-primary btn-sm" data-action="set-space" data-space="audits">前往走查记录校准</button></div>`;
  }

  return `
    <section class="brain-card">
      <div class="brain-toolbar">
        <h1 class="page-h1">评判大脑与活账本</h1>
        <div class="seg-control">${tabs.map((t) => `<button type="button" class="seg-btn ${vm.section === t.id ? 'is-active' : ''}" data-action="set-brain-section" data-section="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
      </div>
      ${
        vm.section === 'rules'
          ? `<div class="toolbar-group">
              <div class="seg-control">
                <button type="button" class="seg-btn ${vm.ruleKind === 'all' ? 'is-active' : ''}" data-action="set-rule-kind" data-kind="all">全部</button>
                <button type="button" class="seg-btn ${vm.ruleKind === 'anti' ? 'is-active' : ''}" data-action="set-rule-kind" data-kind="anti">反模式</button>
                <button type="button" class="seg-btn ${vm.ruleKind === 'upgrade' ? 'is-active' : ''}" data-action="set-rule-kind" data-kind="upgrade">升维模式</button>
              </div>
              <input type="search" class="field-input" style="max-width:240px;" placeholder="搜索规则关键词…" value="${esc(vm.search)}" data-filter="brainSearch" aria-label="搜索规则" />
              <select class="field-select" style="max-width:180px;" data-filter="brainArchFilter" aria-label="按原型筛选"><option value="">全部原型</option>${vm.allArchetypes.map((a) => `<option value="${esc(a.id)}" ${vm.archFilter === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
              ${vm.hasFilters ? `<button type="button" class="btn btn-sm" data-action="clear-brain-filters">清空筛选</button>` : ''}
            </div>`
          : ''
      }
      <div>${body}</div>
    </section>`;
}

/* ===================== Drawers & Modals ===================== */
function renderAgentDrawer(vm) {
  if (!vm) return '';
  return `
    <div class="drawer-backdrop" data-action="close-agent-drawer"></div>
    <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="Agent 载荷与源码">
      <div class="drawer-head">
        <div><div class="insp-label">Agent 交付载荷</div><strong>${esc(vm.subjectName)} (${esc(vm.domain)})</strong></div>
        <button type="button" class="btn btn-sm" data-action="close-agent-drawer" aria-label="关闭抽屉">${ICON.close}</button>
      </div>
      <div class="drawer-body">
        <div class="seg-control" style="flex-wrap:wrap;">${vm.tabs.map((t) => `<button type="button" class="seg-btn ${t.active ? 'is-active' : ''}" data-action="set-agent-tab" data-tab="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
        <div class="toolbar-group">
          <button type="button" class="btn btn-primary btn-sm" data-action="copy-agent-tab">${ICON.copy}<span>复制当前源码</span></button>
          <button type="button" class="btn btn-sm" data-action="copy-subject-brief">复制完整 Brief</button>
        </div>
        <pre class="code-block">${esc(vm.content)}</pre>
      </div>
    </aside>`;
}

function renderPatternDrawer(vm) {
  if (!vm) return '';
  const it = vm.item;
  return `
    <div class="drawer-backdrop" data-action="close-pattern-drawer"></div>
    <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="规则详情">
      <div class="drawer-head">
        <div><strong>${esc(it.title)}</strong> <span class="mono" style="font-size:12px;color:var(--ink-muted);margin-left:6px;">${esc(vm.id)}</span></div>
        <button type="button" class="btn btn-sm" data-action="close-pattern-drawer" aria-label="关闭">${ICON.close}</button>
      </div>
      <div class="drawer-body">
        ${vm.kind === 'AP' ? `<div class="insp-card"><strong>可观测信号</strong><div>${esc(it.observable_signal)}</div><strong>根因</strong><div>${esc(it.root_cause)}</div><strong>修复方向</strong><div>${esc(it.fix_direction)}</div></div>` : `<div class="compare-pair"><div class="compare-box"><strong>平庸默认</strong><div style="margin-top:4px;">${esc(it.mediocre_default)}</div></div><div class="compare-box is-upgraded"><strong>升维表达</strong><div style="margin-top:4px;">${esc(it.upgraded_expression)}</div></div></div>`}
        <button type="button" class="btn btn-primary btn-sm" data-action="copy-pattern-directive">${ICON.copy}<span>复制升维指令给 Agent</span></button>
        <div>
          <h2 class="insp-label" style="margin-bottom:8px;">前往 1:1 标杆解剖参照</h2>
          <div class="toolbar-group">${vm.studioRefs.map((r) => `<button type="button" class="btn btn-sm" data-action="jump-studio" data-id="${esc(r.id)}">${esc(r.name)} →</button>`).join('')}</div>
        </div>
      </div>
    </aside>`;
}

function renderSandboxModal(studioVM) {
  if (!studioVM?.sandboxModalOpen || !studioVM.active?.motion?.sandboxUrl) return '';
  return `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="全屏动效编排沙盒" data-action="close-sandbox-modal">
      <div class="modal-content" data-stop-prop="true">
        <div class="drawer-head">
          <strong>${esc(studioVM.active.name)} · 真实动效编排沙盒</strong>
          <button type="button" class="btn btn-sm" data-action="close-sandbox-modal" aria-label="关闭沙盒">${ICON.close}<span>关闭</span></button>
        </div>
        <iframe class="modal-iframe" sandbox="allow-scripts" src="./${esc(studioVM.active.motion.sandboxUrl)}" title="全屏动效沙盒"></iframe>
      </div>
    </div>`;
}

function renderLightbox(lb) {
  if (!lb) return '';
  return `
    <div class="modal-dialog" role="dialog" aria-modal="true" aria-label="大图预览" data-action="close-lightbox">
      <div style="display:flex;flex-direction:column;align-items:center;gap:12px;" data-stop-prop="true">
        <img class="lightbox-img" src="${esc(lb.src)}" alt="${esc(lb.caption)}" />
        <div style="display:flex;align-items:center;gap:12px;color:#fff;font-size:13px;"><span>${esc(lb.caption)}</span><button type="button" class="btn btn-sm" data-action="close-lightbox">关闭 (Esc)</button></div>
      </div>
    </div>`;
}

function renderApp(state) {
  if (state.loading) return `<main class="boot-state"><h1>Taste Atelier</h1><p>正在装载工作区数据…</p></main>`;
  if (state.error) return `<main class="workspace"><div class="empty-state"><h1>数据装载失败</h1><p>${esc(state.error)}</p><button type="button" class="btn btn-primary" data-action="rebuild">重试</button></div></main>`;

  const headerHtml = renderHeader(selectHeaderVM(state));
  const studioVM = state.ui.activeSpace === 'studio' ? selectStudioVM(state) : null;
  let body = '';
  if (state.ui.activeSpace === 'studio') body = renderStudioSpace(studioVM);
  else if (state.ui.activeSpace === 'compiler') body = renderCompilerSpace(selectCompilerVM(state));
  else if (state.ui.activeSpace === 'audits') body = renderAuditsSpace(selectAuditsVM(state));
  else body = renderPlaybookSpace(selectPlaybookVM(state));

  const toast = state.ui.toast ? `<div class="toast tone-${esc(state.ui.toast.tone)}" role="status">${esc(state.ui.toast.message)}</div>` : '';
  return `${headerHtml}<main class="workspace">${body}</main>${renderAgentDrawer(selectAgentDrawerVM(state))}${renderPatternDrawer(selectPatternDrawerVM(state))}${renderSandboxModal(studioVM)}${renderSliceModal(studioVM)}${renderLightbox(state.ui.lightbox)}${toast}`;
}

async function boot() {
  const root = document.getElementById('app');
  const dataSource = await createAutoDataSource();
  const store = new WorkspaceStore(dataSource);

  const paint = (state) => {
    const scrollBox = document.getElementById('xrayCanvasScroll');
    const prevScrollTop = scrollBox ? scrollBox.scrollTop : 0;
    const activeEl = document.activeElement;
    const keepFilter = activeEl?.getAttribute?.('data-filter');
    const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;

    root.innerHTML = renderApp(state);

    const nextScrollBox = document.getElementById('xrayCanvasScroll');
    if (nextScrollBox && prevScrollTop) nextScrollBox.scrollTop = prevScrollTop;
    if (keepFilter) {
      const restored = root.querySelector(`[data-filter="${keepFilter}"]`);
      if (restored) {
        restored.focus();
        if (selStart !== null && restored.setSelectionRange) restored.setSelectionRange(selStart, selStart);
      }
    }
  };

  store.subscribe(paint);
  window.addEventListener('hashchange', () => store.applyRoute(window.location.hash));

  root.addEventListener('click', async (e) => {
    if (e.target.closest('[data-stop-prop="true"]') && !e.target.closest('[data-action]')) return;
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action');
    const st = store.getState();

    if (action === 'set-space') return store.setSpace(el.getAttribute('data-space'));
    if (action === 'rebuild') return store.rebuildWorkspace();
    if (action === 'select-subject') return store.selectSubject(el.getAttribute('data-id'));
    if (action === 'set-xray-mode') return store.setXrayMode(el.getAttribute('data-mode'));
    if (action === 'set-mobile-pane') return store.setMobileStudioPane(el.getAttribute('data-pane'));
    if (action === 'select-band') return store.selectBand(el.getAttribute('data-band-id'));
    if (action === 'select-control') { e.stopPropagation(); return store.selectBand(el.getAttribute('data-band-id'), el.getAttribute('data-control-id')); }
    if (action === 'jump-band') {
      const bid = el.getAttribute('data-band-id');
      store.selectBand(bid);
      document.getElementById(`band-el-${bid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (action === 'set-inspector-tab') return store.setInspectorTab(el.getAttribute('data-inspector-tab'));
    if (action === 'select-flow') return store.selectFlow(el.getAttribute('data-flow-id'));
    if (action === 'select-flow-step') {
      store.selectFlowStep(el.getAttribute('data-order'));
      const pct = Number(el.getAttribute('data-pct') || 0);
      const box = document.getElementById('xrayCanvasScroll');
      if (box) box.scrollTo({ top: (box.scrollHeight * pct) / 100, behavior: 'smooth' });
      return;
    }
    if (action === 'open-sandbox-modal') return store.openSandboxModal();
    if (action === 'close-sandbox-modal') return store.closeSandboxModal();
    if (action === 'open-slice-modal') return store.openSliceModal();
    if (action === 'close-slice-modal') return store.closeSliceModal();
    if (action === 'open-compiler-for-verdict') return store.openCompilerForVerdict(el.getAttribute('data-id'));
    if (action === 'set-kit-mode') return store.setKitMode(el.getAttribute('data-mode'));
    if (action === 'set-kit-lens') return store.setKitLensFilter(el.getAttribute('data-lens'));
    if (action === 'toggle-kit-slice') return store.toggleKitSlice(el.getAttribute('data-id'));
    if (action === 'clear-kit-slices') return store.clearKitSlices();
    if (action === 'toggle-kit-raw') return store.toggleKitRawMd();
    if (action === 'copy-compiled-kit') {
      const vm = selectCompilerVM(st);
      const ok = await copyToClipboard(vm?.kit?.markdown || '');
      return store.showToast(ok ? `已复制实现包 (~${vm?.kit?.estimated_tokens || 0} tokens)` : '请展开原始 Markdown 契约手动复制', ok ? 'emerald' : 'neutral');
    }
    if (action === 'commit-kit-usage') return store.compileDesignKit({ recordUsage: true });
    if (action === 'open-agent-drawer') return store.openAgentDrawer();
    if (action === 'close-agent-drawer') return store.closeAgentDrawer();
    if (action === 'set-agent-tab') return store.setAgentPayloadTab(el.getAttribute('data-tab'));
    if (action === 'copy-subject-brief') {
      const vm = selectStudioVM(st);
      const ok = await copyToClipboard(vm.active?.briefMarkdown || '');
      return store.showToast(ok ? '已复制完整 Agent 交付包' : '请在「源码与 Brief」抽屉中手动复制', ok ? 'emerald' : 'neutral');
    }
    if (action === 'copy-agent-tab') {
      const vm = selectAgentDrawerVM(st);
      const ok = await copyToClipboard(vm?.content || '');
      return store.showToast(ok ? '已复制当前源码载荷' : '请手动选中代码区复制', ok ? 'emerald' : 'neutral');
    }
    if (action === 'select-verdict') return store.selectVerdict(el.getAttribute('data-id'));
    if (action === 'toggle-compare') return store.toggleCompare();
    if (action === 'select-compare-verdict') return store.selectCompareVerdict(el.getAttribute('data-id'));
    if (action === 'toggle-dim') return store.toggleDim(el.getAttribute('data-dim'));
    if (action === 'open-calibrate') return store.openCalibrate(el.getAttribute('data-dim'));
    if (action === 'close-calibrate') return store.closeCalibrate();
    if (action === 'copy-audit-brief') {
      const vm = selectAuditsVM(st);
      const ok = await copyToClipboard(vm.active?.briefMarkdown || '');
      return store.showToast(ok ? '已复制 Agent 整改 Brief' : '当前环境限制自动复制', ok ? 'emerald' : 'neutral');
    }
    if (action === 'open-pattern') return store.openPatternDrawer(el.getAttribute('data-id'));
    if (action === 'close-pattern-drawer') return store.closePatternDrawer();
    if (action === 'copy-pattern-directive') {
      const vm = selectPatternDrawerVM(st);
      const ok = await copyToClipboard(vm?.directive || '');
      return store.showToast(ok ? '已复制升维指令' : '复制受限', ok ? 'emerald' : 'neutral');
    }
    if (action === 'jump-studio') { store.closePatternDrawer(); return store.selectSubject(el.getAttribute('data-id')); }
    if (action === 'set-brain-section') return store.setBrainSection(el.getAttribute('data-section'));
    if (action === 'set-rule-kind') return store.setBrainRuleKind(el.getAttribute('data-kind'));
    if (action === 'clear-brain-filters') return store.clearBrainFilters();
    if (action === 'open-lightbox') return store.openLightbox(el.getAttribute('data-src'), el.getAttribute('data-caption'));
    if (action === 'close-lightbox') return store.closeLightbox();
  });

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-action="set-xray-opacity"]')) return store.setXrayOpacity(e.target.value);
    const f = e.target.getAttribute?.('data-filter');
    if (f) store.setBrainFilters({ [f]: e.target.value });
  });

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-action="select-subject-dropdown"]')) return store.selectSubject(e.target.value);
    if (e.target.matches('[data-action="select-verdict-dropdown"]')) return store.selectVerdict(e.target.value);
    if (e.target.matches('[data-action="select-kit-verdict"]')) return store.setKitVerdict(e.target.value);
    if (e.target.matches('[data-action="select-kit-archetype"]')) return store.setKitArchetype(e.target.value);
    if (e.target.matches('[data-action="select-kit-expectation"]')) return store.setKitExpectation(e.target.value);
    const f = e.target.getAttribute?.('data-filter');
    if (f) store.setBrainFilters({ [f]: e.target.value });
  });

  root.addEventListener('submit', async (e) => {
    if (e.target.matches('[data-form="extract-slice"]')) {
      e.preventDefault();
      const fd = new FormData(e.target);
      const svm = selectStudioVM(store.getState());
      const solvesRaw = String(fd.get('solves') || '').trim();
      const redline = String(fd.get('do_not_copy') || '').trim();
      await store.extractGoldenSlice({
        subject_id: svm.active?.id || '',
        band_id: svm.active?.selectedBand?.id || '',
        title: String(fd.get('title') || '').trim(),
        lens: String(fd.get('lens') || 'layout'),
        surface_archetypes: [String(fd.get('archetype') || 'product-launch-site')],
        solves_patterns: solvesRaw ? solvesRaw.split(/[,\s]+/).filter(Boolean) : [],
        why_golden: String(fd.get('why_golden') || '').trim(),
        do_not_copy: redline ? [redline] : [],
      });
      return;
    }
    if (!e.target.matches('[data-form="calibrate"]')) return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const vm = selectAuditsVM(store.getState());
    const targetScore = String(fd.get('targetScore') || '').trim();
    const rawNote = String(fd.get('note') || '').trim();
    const note = targetScore ? `[期望分 ${targetScore}] ${rawNote}` : rawNote;
    await store.submitCalibration({
      target: vm.active?.target || '',
      dimension: String(fd.get('dimension') || 'D3'),
      direction: String(fd.get('direction') || 'overestimate'),
      archetypes: vm.active?.archetypes || ['*'],
      note,
    });
  });

  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (e.key === 'Escape') {
      const u = store.getState().ui;
      if (u.lightbox) return store.closeLightbox();
      if (u.sliceModalOpen) return store.closeSliceModal();
      if (u.sandboxModalOpen) return store.closeSandboxModal();
      if (u.agentDrawerOpen) return store.closeAgentDrawer();
      if (u.patternDrawerId) return store.closePatternDrawer();
      if (u.calibrateOpen) return store.closeCalibrate();
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (store.getState().ui.activeSpace === 'studio') {
      if (e.key === 'j' || e.key === 'J') store.stepSubject(1);
      if (e.key === 'k' || e.key === 'K') store.stepSubject(-1);
    }
  });

  await store.init(window.location.hash);
}

boot();
