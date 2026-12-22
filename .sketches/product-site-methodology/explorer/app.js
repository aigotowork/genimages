/**
 * Taste Atelier v4 — Pure Data-Driven Renderer & Delegated Event Dispatcher
 * ZERO direct fetch() calls. All state & ViewModels come from store.js.
 * Main canvas is 100% Human Surface; raw code lives exclusively inside the Agent Drawer.
 */

import { createAutoDataSource } from './datasource.js';
import {
  WorkspaceStore,
  XRAY_MODES,
  INSPECTOR_TABS,
  DIRECTION_LABEL,
  selectHeaderVM,
  selectStudioVM,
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

/** Capability-aware clipboard copy that works honestly on HTTPS/localhost and LAN HTTP. */
async function copyToClipboard(text) {
  if (!text) return false;
  if (window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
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
  } catch {
    return false;
  }
}

const ICON = {
  copy: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5" stroke="currentColor" stroke-width="1.4"/><path d="M11 3.5V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v6.5A1.5 1.5 0 0 0 3 11h.5" stroke="currentColor" stroke-width="1.4"/></svg>',
  code: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  expand: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  refresh: '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.7M13.5 2.5v2.8h-2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
};

/* ===================== Header ===================== */
function renderHeader(vm) {
  return `
    <header class="topbar">
      <div class="brand">
        <span class="brand-mark" aria-hidden="true">T</span>
        <span class="brand-text">Taste Atelier</span>
      </div>
      <nav class="nav-tabs" role="tablist" aria-label="主工作空间">
        ${vm.tabs
          .map(
            (t) => `
          <button type="button" role="tab" aria-selected="${t.id === vm.activeSpace}" class="nav-tab ${t.id === vm.activeSpace ? 'is-active' : ''}" data-action="set-space" data-space="${esc(t.id)}">
            <span class="nav-tab-full">${esc(t.label)}</span>
            <span class="nav-tab-short">${esc(t.shortLabel)}</span>
            <span class="tab-count">${esc(t.count)}</span>
          </button>`
          )
          .join('')}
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

/* ===================== SPACE 1: 1:1 X-Ray Dissection Studio ===================== */
function renderStudioSpace(vm) {
  if (!vm.active) {
    return `<div class="empty-state"><h1>暂无标杆参考对象</h1><p>运行 <code>scripts/capture_dissection.mjs</code> 采集目标网站后点击刷新。</p></div>`;
  }
  const s = vm.active;
  const cw = s.canvas.width || 1440;
  const ch = s.canvas.height || 3600;
  const alpha = (vm.xrayOpacity / 100).toFixed(2);

  const bandsOverlayHtml = s.bands
    .map((band) => {
      const bb = band.bbox || { x: 0, y: 0, width: cw, height: 400 };
      const left = ((bb.x / cw) * 100).toFixed(3);
      const top = ((bb.y / ch) * 100).toFixed(3);
      const width = ((bb.width / cw) * 100).toFixed(3);
      const height = ((bb.height / ch) * 100).toFixed(3);

      const controlsHtml = (band.controls || [])
        .filter((c) => c.bbox && bb.width > 0 && bb.height > 0)
        .map((c) => {
          const cb = c.bbox;
          const cl = (((cb.x - bb.x) / bb.width) * 100).toFixed(2);
          const ct = (((cb.y - bb.y) / bb.height) * 100).toFixed(2);
          const cwPct = ((cb.width / bb.width) * 100).toFixed(2);
          const chPct = ((cb.height / bb.height) * 100).toFixed(2);
          const firstTarget = c.interactions?.[0]?.target || '';
          const tagText = firstTarget ? `⚡ ${c.label || c.type} → ${firstTarget}` : `⚡ ${c.label || c.type}`;
          return `
            <div class="xray-control ${c.selected ? 'is-selected' : ''}"
              style="left:${cl}%;top:${ct}%;width:${cwPct}%;height:${chPct}%;"
              data-action="select-control" data-band-id="${esc(band.id)}" data-control-id="${esc(c.id)}"
              title="${esc(tagText)}">
              <span class="xray-control-label">${esc(c.label || c.type)}</span>
            </div>`;
        })
        .join('');

      return `
        <div class="xray-band ${band.selected ? 'is-selected' : ''}" id="band-el-${esc(band.id)}"
          style="left:${left}%;top:${top}%;width:${width}%;height:${height}%;"
          data-action="select-band" data-band-id="${esc(band.id)}">
          <span class="band-badge">${String(band.index).padStart(2, '0')} · ${esc(band.type)} · ${Math.round(bb.width)}×${Math.round(bb.height)}</span>
          ${controlsHtml}
        </div>`;
    })
    .join('');

  // Right Contextual Inspector content
  let inspContent = '';
  if (vm.inspectorTab === 'band') {
    const sb = s.selectedBand;
    const sc = s.selectedControl;
    const bb = sb?.bbox;
    inspContent = `
      ${
        sb
          ? `<div class="insp-section">
              <h2 class="insp-label">当前选中板块 (${String(sb.index).padStart(2, '0')}/${s.bands.length})</h2>
              <div class="insp-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <strong>${esc(sb.label || sb.id)}</strong>
                  <span class="pill pill-cobalt mono">${esc(sb.type)}</span>
                </div>
                ${bb ? `<div class="mono" style="font-size:11.5px;color:var(--ink-muted);">坐标 x:${Math.round(bb.x)} y:${Math.round(bb.y)} · 尺寸 ${Math.round(bb.width)}×${Math.round(bb.height)}px</div>` : ''}
                ${
                  sc
                    ? `<div style="padding:8px;border-radius:5px;background:var(--cobalt-soft);border:1px solid rgba(37,99,235,0.25);font-size:12px;">
                        <strong>已选控件：${esc(sc.label || sc.type)}</strong>
                        ${(sc.interactions || []).map((it) => `<div class="mono" style="color:var(--cobalt-ink);margin-top:2px;">${esc(it.trigger)} → ${esc(it.intent)} → ${esc(it.target)}</div>`).join('')}
                      </div>`
                    : ''
                }
                ${
                  sb.controls.length
                    ? `<div class="control-list">
                        ${sb.controls
                          .map((c) => {
                            const it = c.interactions?.[0];
                            return `<button type="button" class="control-row ${c.selected ? 'is-selected' : ''}" data-action="select-control" data-band-id="${esc(sb.id)}" data-control-id="${esc(c.id)}">
                              <span>${esc(c.label || c.type)}</span>
                              <span class="control-target">${it ? `→ ${esc(it.target)}` : esc(c.type)}</span>
                            </button>`;
                          })
                          .join('')}
                      </div>`
                    : '<span style="font-size:12px;color:var(--ink-muted);">本板块无独立子交互控件</span>'
                }
              </div>
            </div>`
          : ''
      }
      <div class="insp-section">
        <h2 class="insp-label">全页板块导航 (${s.bands.length})</h2>
        <div class="band-mini-list">
          ${s.bands
            .map(
              (b) => `
            <button type="button" class="band-mini-btn ${b.selected ? 'is-active' : ''}" data-action="jump-band" data-band-id="${esc(b.id)}">
              <span class="mono">${String(b.index).padStart(2, '0')}</span>
              <span class="band-mini-title">${esc(b.label || b.type)}</span>
              <span class="mono" style="font-size:10.5px;">${b.bbox ? `${Math.round(b.bbox.height)}px` : ''}</span>
            </button>`
            )
            .join('')}
        </div>
      </div>
      <div class="insp-section">
        <h2 class="insp-label">文案公式与细节完成度</h2>
        <div class="insp-card">
          ${s.copy.headline_formula ? `<div><strong>${esc(s.copy.headline_formula.pattern)}</strong><div style="color:var(--ink-secondary);margin-top:2px;">“${esc(s.copy.headline_formula.example)}”</div></div>` : ''}
          ${s.copy.value_claim?.primary_promise ? `<div style="font-size:12.5px;color:var(--ink-secondary);">${esc(s.copy.value_claim.primary_promise)}</div>` : ''}
          ${(s.polish.highlights || []).slice(0, 2).map((h) => `<div style="border-top:1px solid var(--border);padding-top:6px;"><strong>${esc(h.title)}</strong><div style="font-size:12px;color:var(--ink-secondary);">${esc(h.why_it_matters || h.evidence || '')}</div></div>`).join('')}
        </div>
      </div>
      ${
        s.doNotCopy.length
          ? `<div class="insp-card is-redline">
              <strong style="font-size:11.5px;color:var(--crimson-ink);letter-spacing:0.04em;">DO NOT COPY · 禁抄红线</strong>
              <ul style="margin:0;padding-left:16px;font-size:12px;color:var(--ink);">
                ${s.doNotCopy.map((d) => `<li>${esc(d)}</li>`).join('')}
              </ul>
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
        ${
          m.sandboxUrl
            ? `<div class="sandbox-frame-wrap">
                <iframe class="sandbox-iframe" sandbox="allow-scripts" src="./${esc(m.sandboxUrl)}" title="${esc(s.name)} 动效编排沙盒"></iframe>
              </div>`
            : '<div class="empty-state">暂无动效沙盒</div>'
        }
      </div>
      <div class="insp-section">
        <h2 class="insp-label">实采编排轨道 (${m.animationsCount} 实例 · ${m.reducedMotionCount} 条减动效)</h2>
        <div class="choreo-chips">
          ${(m.choreographyGroups || []).slice(0, 10).map((g) => `<span class="choreo-chip">${esc(g.name)} ×${esc(g.count)} · ${esc(g.duration_ms)}ms${g.stagger_ms ? ` · +${esc(g.stagger_ms)}ms` : ''}</span>`).join('')}
        </div>
      </div>
      ${
        m.diffs.length
          ? `<div class="insp-section">
              <h2 class="insp-label">滚动空间变化</h2>
              <div class="diff-list">
                ${m.diffs.map((d) => `<div class="diff-item"><div class="mono" style="font-size:11px;color:var(--cobalt-ink);">${esc(d.scrollLabel)} · ${esc(d.selector)}</div><div style="margin-top:2px;color:var(--ink-secondary);">${esc(d.summary)}</div></div>`).join('')}
              </div>
            </div>`
          : ''
      }`;
  } else {
    const vis = s.visual;
    inspContent = `
      <div class="insp-section">
        <h2 class="insp-label">色彩与材质标记 (${esc(vis.polarity)})</h2>
        <div class="swatch-grid">
          ${vis.colorSwatches.map((c) => `<span class="swatch-chip"><span class="swatch-dot" style="background:${esc(c.raw)};"></span><span>${esc(c.hex)}</span></span>`).join('')}
        </div>
        ${vis.fontFamilies.length ? `<div style="font-size:12px;color:var(--ink-secondary);">字体栈：<strong>${esc(vis.fontFamilies.join(' / '))}</strong></div>` : ''}
      </div>
      <div class="insp-section">
        <h2 class="insp-label">排版阶梯标本</h2>
        <div class="typo-list">
          ${vis.typography.map((t) => `<div class="typo-row"><span class="typo-sample" style="font-size:${Math.min(20, Math.max(12, Math.round(Number(t.fontSize || 14) * 0.42)))}px;">${esc(t.tag)} 样本排版</span><span class="typo-meta">${Math.round(Number(t.fontSize || 14))}px / ${esc(t.fontWeight || 400)}</span></div>`).join('')}
        </div>
      </div>
      <div class="insp-section">
        <h2 class="insp-label">流程与转化弧线 (${s.flows.length})</h2>
        ${
          s.flows.length > 1
            ? `<div class="seg-control">${s.flows.map((fl) => `<button type="button" class="seg-btn ${fl.active ? 'is-active' : ''}" data-action="select-flow" data-flow-id="${esc(fl.id)}">${esc(fl.kindLabel)}</button>`).join('')}</div>`
            : ''
        }
        ${
          s.activeFlow
            ? `<div style="display:flex;flex-direction:column;gap:6px;">
                ${(s.activeFlow.steps || []).slice(0, 12).map((st) => `
                  <button type="button" class="flow-step-btn ${st.order === s.activeFlowStep ? 'is-active' : ''}" data-action="select-flow-step" data-order="${esc(st.order)}" data-pct="${esc(st.page_pct ?? 0)}">
                    <div style="display:flex;justify-content:space-between;gap:8px;width:100%;">
                      <strong style="font-size:12.5px;">${String(st.order).padStart(2, '0')} · ${esc(st.heading || st.label || st.role || 'Section')}</strong>
                      <span class="mono" style="font-size:11px;color:var(--ink-muted);">${esc(st.page_pct ?? 0)}%</span>
                    </div>
                    ${st.exit_ctas?.length ? `<div class="mono" style="font-size:11px;color:var(--cobalt-ink);">CTA: ${esc(st.exit_ctas.slice(0, 2).join(' · '))}</div>` : ''}
                  </button>`).join('')}
              </div>`
            : ''
        }
      </div>`;
  }

  return `
    <div class="studio-toolbar">
      <div class="toolbar-group">
        <h1 class="sr-only">${esc(s.name)} 1:1 设计解剖工作台</h1>
        <div class="subject-pills" role="tablist" aria-label="切换标杆网站">
          ${vm.subjects.map((it) => `<button type="button" role="tab" aria-selected="${it.active}" class="subject-pill ${it.active ? 'is-active' : ''}" data-action="select-subject" data-id="${esc(it.id)}">${esc(it.name)}</button>`).join('')}
        </div>
        <select class="subject-select-mobile" data-action="select-subject-dropdown" aria-label="选择标杆网站">
          ${vm.subjects.map((it) => `<option value="${esc(it.id)}" ${it.active ? 'selected' : ''}>${esc(it.name)} (${esc(it.domain)})</option>`).join('')}
        </select>
        <span class="kbd-hint mono">J / K</span>
      </div>
      <div class="toolbar-group">
        <div class="seg-control" role="radiogroup" aria-label="透视模式">
          ${XRAY_MODES.map((m) => `<button type="button" class="seg-btn ${vm.xrayMode === m.id ? 'is-active' : ''}" data-action="set-xray-mode" data-mode="${esc(m.id)}">${esc(m.label)}</button>`).join('')}
        </div>
        ${
          vm.xrayMode === 'xray'
            ? `<label class="opacity-control"><span>叠加</span><input type="range" min="15" max="95" value="${esc(vm.xrayOpacity)}" data-action="set-xray-opacity" aria-label="灰屏叠层透明度" /><span class="mono">${esc(vm.xrayOpacity)}%</span></label>`
            : ''
        }
      </div>
      <div class="toolbar-group">
        <button type="button" class="btn btn-sm" data-action="open-agent-drawer">${ICON.code}<span>Agent 源码</span></button>
        <button type="button" class="btn btn-primary btn-sm" data-action="copy-subject-brief">${ICON.copy}<span>复制交付包</span></button>
      </div>
    </div>

    <div class="studio-split">
      <section class="canvas-frame" aria-label="1:1 长图叠层画布">
        <div class="canvas-bar">
          <span><strong>${esc(s.name)}</strong> · <span class="mono">${esc(s.domain)}</span></span>
          <span class="mono">1:1 坐标基准 ${cw}×${ch}px · ${s.bands.length} 板块</span>
        </div>
        <div class="canvas-scroll" id="xrayCanvasScroll" tabindex="0" aria-label="1:1 长图叠层滚动区">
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

/* ===================== SPACE 2: Audits & Triage ===================== */
function renderAuditsSpace(vm) {
  if (!vm.active) return `<div class="empty-state"><h1>暂无走查裁决</h1><p>运行 <code>judgment/engine.py</code> 后点击刷新。</p></div>`;
  const v = vm.active;
  const scoreColor = v.computed.weighted_score < 60 ? 'var(--crimson-ink)' : v.computed.weighted_score < v.computed.quality_bar ? 'var(--amber-ink)' : 'var(--emerald-ink)';

  return `
    <div class="audit-strip">
      <div class="toolbar-group">
        ${vm.items.map((it) => `<button type="button" class="subject-pill ${it.active ? 'is-active' : ''}" data-action="select-verdict" data-id="${esc(it.id)}"><span class="mono">${esc(it.score)}</span><span>${esc(it.target)}</span></button>`).join('')}
      </div>
      ${vm.canCompare ? `<button type="button" class="btn btn-sm ${vm.compareMode ? 'btn-cobalt' : ''}" data-action="toggle-compare">${vm.compareMode ? '退出对比' : '并排对比'}</button>` : ''}
    </div>

    ${
      vm.compareMode && vm.compareTarget
        ? `<section class="audit-card" style="margin-bottom:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
              <h2 class="insp-label">双裁决八维并排对比</h2>
              <div class="toolbar-group">
                ${vm.items.filter((i) => i.id !== v.id).map((i) => `<button type="button" class="btn btn-sm ${i.id === vm.compareTarget.id ? 'btn-primary' : ''}" data-action="select-compare-verdict" data-id="${esc(i.id)}">对比 ${esc(i.target)}</button>`).join('')}
              </div>
            </div>
            <table class="compare-table">
              <thead><tr><th>维度</th><th>${esc(v.target)} (${esc(v.computed.weighted_score)})</th><th>${esc(vm.compareTarget.target)} (${esc(vm.compareTarget.computed.weighted_score)})</th><th>差值</th></tr></thead>
              <tbody>
                ${vm.compareRows.map((r) => `<tr><td class="mono">${esc(r.id)} ${esc(r.name)}</td><td class="mono">${r.left}</td><td class="mono">${r.right}</td><td class="mono" style="color:${r.delta > 0 ? 'var(--emerald-ink)' : r.delta < 0 ? 'var(--crimson-ink)' : 'var(--ink-muted)'};">${r.delta > 0 ? '+' : ''}${r.delta}</td></tr>`).join('')}
              </tbody>
            </table>
          </section>`
        : ''
    }

    <article class="audit-card">
      <div class="audit-hero">
        <div>
          <div class="toolbar-group" style="margin-bottom:6px;">
            <span class="pill pill-${esc(v.status.tone)}">${esc(v.status.label)}</span>
            ${(v.archetypes || []).map((a) => `<span class="pill pill-muted mono">${esc(a)}</span>`).join('')}
          </div>
          <h1 class="page-h1">${esc(v.target)}</h1>
        </div>
        <div class="toolbar-group">
          <span class="big-score" style="color:${scoreColor};">${esc(v.computed.weighted_score)}</span>
          <span style="font-size:12px;color:var(--ink-muted);">/ ${esc(v.computed.quality_bar)} 达标线</span>
          <button type="button" class="btn btn-primary btn-sm" data-action="copy-audit-brief">${ICON.copy}<span>复制整改 Brief</span></button>
          <button type="button" class="btn btn-sm" data-action="open-calibrate" data-dim="${esc(v.weakestDim?.id || 'D3')}">校准分歧</button>
        </div>
      </div>

      <div class="mini-health-strip">
        ${v.dimensions.map((d) => `
          <button type="button" class="mini-dim-chip ${d.selected ? 'is-active' : ''}" data-action="toggle-dim" data-dim="${esc(d.id)}">
            <div style="display:flex;justify-content:space-between;font-size:11.5px;"><span class="mono" style="color:var(--ink-muted);">${esc(d.id)}</span><strong class="mono">${d.score}</strong></div>
            <div class="mini-dim-bar"><span class="mini-dim-fill tone-${esc(d.band)}" style="width:${d.score}%;"></span></div>
          </button>`).join('')}
      </div>

      ${
        vm.calibrateOpen
          ? `<form class="calibrate-form" data-form="calibrate">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h2 class="insp-label" style="color:var(--cobalt-ink);">记录人机审美分歧校准 · ${esc(v.target)}</h2>
                <button type="button" class="btn btn-sm" data-action="close-calibrate">收起</button>
              </div>
              <div class="calibrate-grid">
                <label class="field-label">维度<select name="dimension" class="field-select">${v.dimensions.map((d) => `<option value="${esc(d.id)}" ${d.id === vm.calibrateDim ? 'selected' : ''}>${esc(d.id)} ${esc(d.name)} (${d.score}分)</option>`).join('')}</select></label>
                <label class="field-label">分歧方向<select name="direction" class="field-select"><option value="overestimate">Agent 高估了</option><option value="underestimate">Agent 低估了</option><option value="misclassified">归类有误</option></select></label>
                <label class="field-label">期望目标分 (可选)<input type="number" name="targetScore" min="0" max="100" placeholder="例如 86" class="field-input" /></label>
              </div>
              <label class="field-label">你的真实判断依据<textarea name="note" required class="field-textarea" placeholder="写明为何认为打分偏高/偏低，后续自动注入评判任务书…"></textarea></label>
              <div style="display:flex;justify-content:flex-end;gap:8px;"><button type="button" class="btn btn-sm" data-action="close-calibrate">取消</button><button type="submit" class="btn btn-cobalt btn-sm">保存校准</button></div>
            </form>`
          : ''
      }

      <div>
        <h2 class="insp-label" style="margin-bottom:10px;">首要平庸项诊断 (${v.findings.length})</h2>
        ${
          v.findings.length
            ? `<div class="findings-grid">
                ${v.findings.map((mf) => `
                  <div class="finding-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                      <span class="mono" style="font-size:11.5px;color:var(--ink-muted);">${esc(mf.dimension)} · ${esc(mf.dimName)}</span>
                      ${mf.upgrade_ref ? `<button type="button" class="pattern-chip ${mf.linkedKind === 'AP' ? 'is-ap' : ''}" data-action="open-pattern" data-id="${esc(mf.upgrade_ref)}">${esc(mf.upgrade_ref)}</button>` : ''}
                    </div>
                    <strong>${esc(mf.symptom)}</strong>
                    <div style="font-size:12px;color:var(--ink-secondary);">${esc(mf.evidence)}</div>
                  </div>`).join('')}
              </div>`
            : '<p style="color:var(--ink-muted);">无 60–79 分平庸项。</p>'
        }
      </div>

      <div>
        <h2 class="insp-label" style="margin-bottom:8px;">八维加权明细（点击行展开物理证据）</h2>
        <div class="dim-chart">
          ${v.dimensions.map((d) => `
            <div class="dim-row-wrap">
              <div class="dim-row ${d.selected ? 'is-selected' : ''}">
                <button type="button" class="dim-row-trigger" data-action="toggle-dim" data-dim="${esc(d.id)}" aria-expanded="${d.selected}">
                  <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><span class="mono" style="color:var(--ink-muted);margin-right:6px;">${esc(d.id)}</span>${esc(d.name)}</span>
                  <span class="dim-track-wrap">
                    <span class="dim-track"><span class="dim-fill tone-${esc(d.band)}" style="width:${d.score}%;"></span></span>
                    <span class="dim-qbar" style="left:${v.computed.quality_bar}%;" title="达标线 ${v.computed.quality_bar}"></span>
                  </span>
                  <span class="mono" style="text-align:right;"><strong>${d.score}</strong> <span style="color:var(--ink-muted);font-size:11px;">${d.weight}%</span></span>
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

      <div>
        <h2 class="insp-label" style="margin-bottom:8px;">用户期望契约 (${v.passingChecks.length}/${v.passingChecks.length + v.failingChecks.length} 通过)</h2>
        ${v.failingChecks.map((c) => `<div style="padding:8px 10px;border-left:3px solid var(--crimson);background:var(--crimson-soft);margin-bottom:6px;font-size:12.5px;"><strong class="mono">${esc(c.clause_id)}</strong> ${esc(c.evidence)}</div>`).join('')}
        ${
          v.passingChecks.length
            ? `<details class="checks-details"><summary><span>✓ ${v.passingChecks.length} 项期望契约已通过</span><span style="color:var(--ink-muted);font-size:12px;">展开核对</span></summary><div style="margin-top:8px;display:grid;gap:6px;">${v.passingChecks.map((c) => `<div style="font-size:12px;color:var(--ink-secondary);"><strong class="mono" style="color:var(--emerald-ink);">${esc(c.clause_id)}</strong> · ${esc(c.evidence)}</div>`).join('')}</div></details>`
            : ''
        }
      </div>
    </article>`;
}

/* ===================== SPACE 3: Playbook ===================== */
function renderPlaybookSpace(vm) {
  const tabs = [
    { id: 'archetypes', label: `场景原型 (${vm.counts.archetypes})` },
    { id: 'presets', label: `期望契约 (${vm.counts.presets})` },
    { id: 'anti', label: `反模式 (${vm.counts.anti})` },
    { id: 'upgrade', label: `升维模式 (${vm.counts.upgrade})` },
    { id: 'calibrations', label: `人类校准 (${vm.counts.calibrations})` },
  ];

  let body = '';
  if (vm.section === 'archetypes') {
    body = vm.archetypes.map((a) => `
      <div class="arch-row">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap;">
          <div><strong>${esc(a.name)}</strong> <span class="mono" style="font-size:11.5px;color:var(--ink-muted);">${esc(a.id)}</span></div>
          <span class="pill pill-muted">${esc(a.density_target || '')}</span>
        </div>
        <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(a.primary_user_job)}</div>
        <div class="weight-bar">${a.weightSegments.map((seg) => `<span class="weight-seg" style="width:${seg.weight}%;background:${seg.color};" title="${seg.id} ${seg.layer}: ${seg.weight}%"></span>`).join('')}</div>
      </div>`).join('');
  } else if (vm.section === 'presets') {
    body = vm.presets.map((p) => `
      <div class="arch-row">
        <strong>${esc(p.name)} <span class="mono" style="color:var(--ink-muted);font-size:11.5px;">${esc(p.id)}</span></strong>
        <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(p.aesthetic_direction)}</div>
      </div>`).join('');
  } else if (vm.section === 'anti') {
    body = vm.antiPatterns.length
      ? vm.antiPatterns.map((ap) => `
          <div class="arch-row">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <button type="button" class="pattern-chip is-ap" data-action="open-pattern" data-id="${esc(ap.id)}">${esc(ap.id)}</button>
              <div class="toolbar-group">${ap.citations.map((c) => `<button type="button" class="btn btn-sm" data-action="select-verdict" data-id="${esc(c.id)}">引用：${esc(c.target)}</button>`).join('')}</div>
            </div>
            <strong>${esc(ap.title)}</strong>
            <div style="font-size:12.5px;color:var(--ink-secondary);">${esc(ap.observable_signal)}</div>
          </div>`).join('')
      : `<div class="empty-state"><p>无匹配反模式。</p><button type="button" class="btn btn-sm" data-action="clear-brain-filters">清空筛选</button></div>`;
  } else if (vm.section === 'upgrade') {
    body = vm.upgradePatterns.length
      ? vm.upgradePatterns.map((up) => `
          <div class="arch-row">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <button type="button" class="pattern-chip" data-action="open-pattern" data-id="${esc(up.id)}">${esc(up.id)}</button>
              <div class="toolbar-group">${up.citations.map((c) => `<button type="button" class="btn btn-sm" data-action="select-verdict" data-id="${esc(c.id)}">引用：${esc(c.target)}</button>`).join('')}</div>
            </div>
            <strong>${esc(up.title)}</strong>
            <div class="compare-pair">
              <div class="compare-box"><strong>平庸默认</strong><div style="margin-top:4px;color:var(--ink-secondary);">${esc(up.mediocre_default)}</div></div>
              <div class="compare-box is-upgraded"><strong>升维表达</strong><div style="margin-top:4px;">${esc(up.upgraded_expression)}</div></div>
            </div>
          </div>`).join('')
      : `<div class="empty-state"><p>无匹配升维模式。</p><button type="button" class="btn btn-sm" data-action="clear-brain-filters">清空筛选</button></div>`;
  } else {
    body = vm.calibrations.length
      ? vm.calibrations.map((c) => `<div class="arch-row"><strong class="mono">${esc(c.id)} · ${esc(c.dimension)} (${esc(DIRECTION_LABEL[c.direction] || c.direction)})</strong><div>${esc(c.note)}</div></div>`).join('')
      : `<div class="empty-state"><p>尚无人机审美分歧校准记录。</p><button type="button" class="btn btn-primary btn-sm" data-action="set-space" data-space="audits">前往走查记录校准</button></div>`;
  }

  return `
    <section class="brain-card">
      <div class="brain-toolbar">
        <h1 class="page-h1">评判大脑与活账本</h1>
        <div class="seg-control">${tabs.map((t) => `<button type="button" class="seg-btn ${vm.section === t.id ? 'is-active' : ''}" data-action="set-brain-section" data-section="${esc(t.id)}">${esc(t.label)}</button>`).join('')}</div>
      </div>
      ${
        ['anti', 'upgrade', 'calibrations'].includes(vm.section)
          ? `<div class="toolbar-group">
              <input type="search" class="field-input" style="max-width:260px;" placeholder="搜索规则 ID 或关键词…" value="${esc(vm.search)}" data-filter="brainSearch" aria-label="搜索规则" />
              <select class="field-select" style="max-width:190px;" data-filter="brainArchFilter" aria-label="按原型筛选"><option value="">全部原型</option>${vm.allArchetypes.map((a) => `<option value="${esc(a.id)}" ${vm.archFilter === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>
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
        <div><div class="insp-label">AGENT PAYLOAD · 机器交付载荷</div><strong>${esc(vm.subjectName)} (${esc(vm.domain)})</strong></div>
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
    <aside class="drawer-panel" role="dialog" aria-modal="true" aria-label="模式详情">
      <div class="drawer-head">
        <div><span class="pattern-chip ${vm.kind === 'AP' ? 'is-ap' : ''}">${esc(vm.id)}</span><strong style="margin-left:8px;">${esc(it.title)}</strong></div>
        <button type="button" class="btn btn-sm" data-action="close-pattern-drawer" aria-label="关闭">${ICON.close}</button>
      </div>
      <div class="drawer-body">
        ${
          vm.kind === 'AP'
            ? `<div class="insp-card"><strong>可观测信号</strong><div>${esc(it.observable_signal)}</div><strong>根因</strong><div>${esc(it.root_cause)}</div><strong>修复方向</strong><div>${esc(it.fix_direction)}</div></div>`
            : `<div class="compare-pair"><div class="compare-box"><strong>平庸默认</strong><div style="margin-top:4px;">${esc(it.mediocre_default)}</div></div><div class="compare-box is-upgraded"><strong>升维表达</strong><div style="margin-top:4px;">${esc(it.upgraded_expression)}</div></div></div>`
        }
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
          <strong>${esc(studioVM.active.name)} · 真实动效编排沙盒 (${studioVM.active.motion.animationsCount} 动画实例)</strong>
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
  else if (state.ui.activeSpace === 'audits') body = renderAuditsSpace(selectAuditsVM(state));
  else body = renderPlaybookSpace(selectPlaybookVM(state));

  const toast = state.ui.toast ? `<div class="toast tone-${esc(state.ui.toast.tone)}" role="status">${esc(state.ui.toast.message)}</div>` : '';
  return `${headerHtml}<main class="workspace">${body}</main>${renderAgentDrawer(selectAgentDrawerVM(state))}${renderPatternDrawer(selectPatternDrawerVM(state))}${renderSandboxModal(studioVM)}${renderLightbox(state.ui.lightbox)}${toast}`;
}

/* ===================== Bootstrap & Delegated Events ===================== */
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
    if (action === 'open-agent-drawer') return store.openAgentDrawer();
    if (action === 'close-agent-drawer') return store.closeAgentDrawer();
    if (action === 'set-agent-tab') return store.setAgentPayloadTab(el.getAttribute('data-tab'));
    if (action === 'copy-subject-brief') {
      const vm = selectStudioVM(st);
      const ok = await copyToClipboard(vm.active?.briefMarkdown || '');
      return store.showToast(ok ? '已复制完整 Agent 交付包' : '当前环境限制自动复制，请在 Agent 源码抽屉中手动复制', ok ? 'emerald' : 'neutral');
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
    if (action === 'clear-brain-filters') return store.clearBrainFilters();
    if (action === 'open-lightbox') return store.openLightbox(el.getAttribute('data-src'), el.getAttribute('data-caption'));
    if (action === 'close-lightbox') return store.closeLightbox();
  });

  root.addEventListener('input', (e) => {
    if (e.target.matches('[data-action="set-xray-opacity"]')) {
      store.setXrayOpacity(e.target.value);
      return;
    }
    const f = e.target.getAttribute?.('data-filter');
    if (f) store.setBrainFilters({ [f]: e.target.value });
  });

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-action="select-subject-dropdown"]')) {
      store.selectSubject(e.target.value);
      return;
    }
    const f = e.target.getAttribute?.('data-filter');
    if (f) store.setBrainFilters({ [f]: e.target.value });
  });

  root.addEventListener('submit', async (e) => {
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
