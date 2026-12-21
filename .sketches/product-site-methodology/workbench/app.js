(() => {
  'use strict';

  const PRESET_TAGS = [
    '浅色标杆',
    '首屏极佳',
    '对比清晰',
    '克制动效',
    '高转化',
  ];

  const POOL_LABELS = {
    in_pool: '抽签池',
    archive_only: '仅存档',
    anti_specimen: '反面教材',
    discarded: '已丢弃',
  };

  const QUALITY_LABELS = {
    unassessed: '未评估',
    'all-round': '全能标杆',
    'structure-only': '仅学结构',
    'visual-only': '仅学视觉',
  };

  const LIFECYCLE_LABELS = {
    candidate: '候选',
    verified: '已实证',
    canonical: '典范标杆',
    deprecated: '已废弃',
  };

  const SAFE_CSS_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s\/]+\))$/i;

  const state = {
    inbox: [],
    specimens: [],
    patterns: [],
    stats: {
      inbox_pending: 0,
      inbox_failed: 0,
      total_specimens: 0,
      in_pool: 0,
      archive_only: 0,
      anti_specimen: 0,
    },
    showAllInbox: false,
    poolFilter: 'all',
    facetFilter: '',
    searchQuery: '',
    selectedSlug: null,
    activeView: 'desktop-folds',
    activeMobilePane: 'list',
    compareMode: false,
    compareSlugA: '',
    compareSlugB: '',
    detail: null,
    draft: null,
    dirty: false,
  };

  const $ = (id) => document.getElementById(id);

  const els = {
    workspace: $('workspace'),
    mobilePaneNav: $('mobile-pane-nav'),
    statInbox: $('stat-inbox'),
    statInPool: $('stat-in-pool'),
    statArchive: $('stat-archive'),
    statAnti: $('stat-anti'),
    statTotal: $('stat-total'),
    btnCompareMode: $('btn-compare-mode'),
    btnRollPreview: $('btn-roll-preview'),
    btnRefresh: $('btn-refresh'),
    inboxForm: $('inbox-form'),
    inboxUrl: $('inbox-url'),
    inboxNote: $('inbox-note'),
    inboxFeedback: $('inbox-feedback'),
    queueCount: $('queue-count'),
    btnCopyAgentQueue: $('btn-copy-agent-queue'),
    toggleInboxAll: $('toggle-inbox-all'),
    inboxList: $('inbox-list'),
    poolFilterTabs: $('pool-filter-tabs'),
    specimenSearch: $('specimen-search'),
    specimenFacetFilter: $('specimen-facet-filter'),
    specimenVisibleCount: $('specimen-visible-count'),
    specimenList: $('specimen-list'),
    stageEmpty: $('stage-empty'),
    stageActive: $('stage-active'),
    stageCompare: $('stage-compare'),
    stageTitle: $('stage-title'),
    stageSlug: $('stage-slug'),
    stageUrl: $('stage-url'),
    stageCaptureMeta: $('stage-capture-meta'),
    btnCopyAgentBrief: $('btn-copy-agent-brief'),
    btnNextSpecimen: $('btn-next-specimen'),
    poolFeedback: $('pool-feedback'),
    viewTabs: $('view-tabs'),
    stageBody: $('stage-body'),
    btnExitCompare: $('btn-exit-compare'),
    compareSelectA: $('compare-select-a'),
    compareSelectB: $('compare-select-b'),
    compareBodyA: $('compare-body-a'),
    compareBodyB: $('compare-body-b'),
    inspectorEmpty: $('inspector-empty'),
    curationForm: $('curation-form'),
    curationMissingNote: $('curation-missing-note'),
    inspectorUsage: $('inspector-usage'),
    fieldQuality: $('field-quality'),
    fieldLifecycle: $('field-lifecycle'),
    fieldAllowRef: $('field-allow-ref'),
    activeTags: $('active-tags'),
    presetTags: $('preset-tags'),
    tagInput: $('tag-input'),
    btnAddTag: $('btn-add-tag'),
    notesInput: $('notes-input'),
    patternsSelectedCount: $('patterns-selected-count'),
    activePatterns: $('active-patterns'),
    patternPicker: $('pattern-picker'),
    patternSearchInput: $('pattern-search-input'),
    patternDropdown: $('pattern-dropdown'),
    saveFeedback: $('save-feedback'),
    dirtyBadge: $('dirty-badge'),
    btnSaveCuration: $('btn-save-curation'),
    lightbox: $('lightbox'),
    lightboxCanvas: $('lightbox-canvas'),
    lightboxCaption: $('lightbox-caption'),
    lightboxClose: $('lightbox-close'),
    rollDialog: $('roll-dialog'),
    rollBody: $('roll-body'),
    rollClose: $('roll-close'),
  };

  function isSafeHttpUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        // fallback below for LAN HTTP
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }

  function setMobilePane(pane) {
    state.activeMobilePane = pane;
    if (els.workspace) {
      els.workspace.dataset.activePane = pane;
    }
    if (els.mobilePaneNav) {
      els.mobilePaneNav.querySelectorAll('.mobile-pane-btn').forEach((btn) => {
        const active = btn.dataset.pane === pane;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
    }
  }

  function updateDirtyUI() {
    if (els.dirtyBadge) {
      els.dirtyBadge.hidden = !state.dirty;
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    return data;
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function formatShortTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function nowClock() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  function setInlineStatus(el, msg, kind = '') {
    if (!el) return;
    el.textContent = msg;
    el.className = 'inline-status' + (kind ? ` is-${kind}` : '');
  }

  function setSaveStatus(msg, kind = '') {
    if (!els.saveFeedback) return;
    els.saveFeedback.textContent = msg;
    els.saveFeedback.className = 'save-status' + (kind ? ` is-${kind}` : '');
  }

  function getPatternName(pid) {
    const found = state.patterns.find((p) => p.id === pid);
    return found ? found.name : pid;
  }

  /* --- State Loading --- */
  async function refreshState({ preserveSelection = true } = {}) {
    const data = await apiFetch('/api/state');
    state.inbox = data.inbox || [];
    state.specimens = data.specimens || [];
    state.patterns = data.patterns || [];
    state.stats = data.stats || state.stats;

    renderStats();
    renderInbox();
    renderFacetFilterOptions();
    renderSpecimenList();

    if (state.compareMode) {
      syncCompareSelection();
      renderCompareView();
    }

    if (preserveSelection && state.selectedSlug) {
      const stillExists = state.specimens.some((s) => s.slug === state.selectedSlug);
      if (stillExists) {
        await loadSpecimenDetail(state.selectedSlug);
        return;
      }
    }

    if (!state.selectedSlug && state.specimens.length > 0) {
      await selectSpecimen(state.specimens[0].slug, { switchMobilePane: false, exitCompare: false });
    } else if (state.specimens.length === 0) {
      state.selectedSlug = null;
      state.detail = null;
      state.draft = null;
      state.dirty = false;
      updateDirtyUI();
      renderStage();
      renderInspector();
    }
  }

  async function selectSpecimen(slug, { switchMobilePane = true, exitCompare = true } = {}) {
    if (exitCompare && state.compareMode) {
      setCompareMode(false);
    }
    state.selectedSlug = slug;
    renderSpecimenList();
    if (switchMobilePane && window.innerWidth < 960) {
      setMobilePane('stage');
    }
    await loadSpecimenDetail(slug);
  }

  function stepSpecimen(delta) {
    const items = getFilteredSpecimens();
    if (items.length === 0) return;
    const idx = items.findIndex((s) => s.slug === state.selectedSlug);
    const nextIdx = idx < 0 ? 0 : (idx + delta + items.length) % items.length;
    selectSpecimen(items[nextIdx].slug, { switchMobilePane: false });
  }

  async function loadSpecimenDetail(slug) {
    const detail = await apiFetch(`/api/specimens/${encodeURIComponent(slug)}`);
    state.detail = detail;
    const cur = detail.curation || {};
    state.draft = {
      pool_decision: cur.pool_decision || 'archive_only',
      lifecycle: cur.lifecycle || 'candidate',
      quality_profile: cur.quality_profile || 'unassessed',
      allow_as_explore_ref: Boolean(cur.allow_as_explore_ref),
      human_tags: Array.isArray(cur.human_tags) ? [...cur.human_tags] : [],
      human_notes: cur.human_notes || '',
      mapped_patterns: Array.isArray(cur.mapped_patterns) ? [...cur.mapped_patterns] : [],
    };
    state.dirty = false;
    updateDirtyUI();
    setInlineStatus(els.poolFeedback, '');
    setSaveStatus(
      detail.curation
        ? (cur.updated_at ? `更新于 ${formatShortTime(cur.updated_at)}` : '')
        : '缺少 curation.json',
      detail.curation ? '' : 'dirty'
    );
    renderStage();
    renderInspector();
  }

  /* --- Rendering: Topbar & Left Sidebar --- */
  function renderStats() {
    els.statInbox.textContent = String(state.stats.inbox_pending ?? 0);
    els.statInPool.textContent = String(state.stats.in_pool ?? 0);
    els.statArchive.textContent = String(state.stats.archive_only ?? 0);
    els.statAnti.textContent = String(state.stats.anti_specimen ?? 0);
    els.statTotal.textContent = String(state.stats.total_specimens ?? 0);
  }

  function renderInbox() {
    const pendingItems = state.inbox.filter((i) => i.status === 'pending');
    const activeQueueItems = state.inbox.filter(
      (i) => i.status === 'pending' || i.status === 'capture_failed'
    );
    const totalCount = state.inbox.length;
    const pendingCount = pendingItems.length;
    const hasOtherItems = totalCount > activeQueueItems.length;
    const specimenSlugs = new Set(state.specimens.map((s) => s.slug));

    if (!hasOtherItems && state.showAllInbox) {
      state.showAllInbox = false;
    }

    // Queue count strictly matches topbar 待探索 (pending)
    els.queueCount.textContent = String(pendingCount);

    if (hasOtherItems) {
      els.toggleInboxAll.hidden = false;
      els.toggleInboxAll.textContent = state.showAllInbox
        ? '仅看待探索'
        : `显示全部 (${totalCount})`;
    } else {
      els.toggleInboxAll.hidden = true;
    }

    const list = state.showAllInbox ? [...state.inbox].reverse() : [...activeQueueItems].reverse();
    if (list.length === 0) {
      els.inboxList.innerHTML = '<li class="list-empty">当前没有待探索网站。</li>';
      return;
    }

    els.inboxList.innerHTML = list
      .map((item) => {
        const errMsg = item.capture_error?.message || '';
        const isFailed = item.status === 'capture_failed';
        const isAnalyzedOrCurated = item.status === 'analyzed' || item.status === 'curated';
        const canJump = isAnalyzedOrCurated && specimenSlugs.has(item.slug);
        const sub = [item.focus, item.note].filter(Boolean).join(' · ') || item.url;

        const slugMarkup = canJump
          ? `<button type="button" class="inbox-slug-link" data-jump-specimen="${escapeHtml(item.slug)}" title="跳转到标本 ${escapeHtml(item.slug)}">${escapeHtml(item.slug)} ↗</button>`
          : `<div class="inbox-slug" title="${escapeHtml(item.url)}">${escapeHtml(item.slug)}</div>`;

        const subMarkup = isFailed && errMsg
          ? `<div class="inbox-sub is-error-hint" title="${escapeHtml(errMsg)}">${escapeHtml(errMsg)}</div>`
          : `<div class="inbox-sub" title="${escapeHtml(sub)}">${escapeHtml(sub)}</div>`;

        const badgeTitle = isFailed && errMsg ? ` title="${escapeHtml(errMsg)}"` : '';
        const badgeLabel = isFailed ? '采集失败' : item.status;

        let actionButtons = '';
        if (isFailed) {
          actionButtons = `
            <button type="button" class="btn-mini is-retry" data-retry-id="${escapeHtml(item.id)}" title="重置为 pending 重试采集">重试</button>
            <button type="button" class="btn-mini is-danger" data-delete-id="${escapeHtml(item.id)}" title="删除该条">删除</button>
          `;
        } else if (item.status === 'pending') {
          actionButtons = `
            <button type="button" class="btn-mini" data-skip-id="${escapeHtml(item.id)}" title="跳过该条">跳过</button>
            <button type="button" class="btn-mini is-danger" data-delete-id="${escapeHtml(item.id)}" title="删除该条">删除</button>
          `;
        } else if (!canJump && item.status !== 'skipped' && item.status !== 'curated') {
          actionButtons = `
            <button type="button" class="btn-mini" data-skip-id="${escapeHtml(item.id)}" title="跳过该条">跳过</button>
            <button type="button" class="btn-mini is-danger" data-delete-id="${escapeHtml(item.id)}" title="删除该条">删除</button>
          `;
        } else {
          actionButtons = `
            <button type="button" class="btn-mini is-danger" data-delete-id="${escapeHtml(item.id)}" title="删除该条">删除</button>
          `;
        }

        return `
          <li class="inbox-item" data-inbox-id="${escapeHtml(item.id)}">
            <div class="inbox-item-main">
              ${slugMarkup}
              ${subMarkup}
            </div>
            <div class="inbox-item-actions">
              <span class="status-badge status-${escapeHtml(item.status)}"${badgeTitle}>${escapeHtml(badgeLabel)}</span>
              ${actionButtons}
            </div>
          </li>
        `;
      })
      .join('');
  }

  function renderFacetFilterOptions() {
    if (!els.specimenFacetFilter) return;
    const tagCounts = new Map();
    const patternCounts = new Map();

    for (const sp of state.specimens) {
      const cur = sp.curation || {};
      for (const t of cur.human_tags || []) {
        tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
      }
      for (const p of cur.mapped_patterns || []) {
        patternCounts.set(p, (patternCounts.get(p) || 0) + 1);
      }
    }

    const parts = ['<option value="">全部标签 / 模式</option>'];
    const sortedTags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (sortedTags.length > 0) {
      parts.push(
        `<optgroup label="按标签筛选">${sortedTags
          .map(([t, c]) => `<option value="tag:${escapeHtml(t)}"># ${escapeHtml(t)} (${c})</option>`)
          .join('')}</optgroup>`
      );
    }

    const sortedPatterns = [...patternCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (sortedPatterns.length > 0) {
      parts.push(
        `<optgroup label="按关联模式筛选">${sortedPatterns
          .map(([pid, c]) => `<option value="pattern:${escapeHtml(pid)}">${escapeHtml(getPatternName(pid))} (${c})</option>`)
          .join('')}</optgroup>`
      );
    }

    els.specimenFacetFilter.innerHTML = parts.join('');
    const hasCurrent = [...els.specimenFacetFilter.options].some((o) => o.value === state.facetFilter);
    if (!hasCurrent) {
      state.facetFilter = '';
    }
    els.specimenFacetFilter.value = state.facetFilter;
  }

  function getFilteredSpecimens() {
    const q = state.searchQuery.trim().toLowerCase();
    const facet = state.facetFilter;
    return state.specimens.filter((sp) => {
      const cur = sp.curation || {};
      const pool = cur.pool_decision || 'archive_only';
      if (state.poolFilter !== 'all' && pool !== state.poolFilter) {
        return false;
      }
      if (facet.startsWith('tag:')) {
        const tagVal = facet.slice(4);
        if (!(cur.human_tags || []).includes(tagVal)) return false;
      } else if (facet.startsWith('pattern:')) {
        const patVal = facet.slice(8);
        if (!(cur.mapped_patterns || []).includes(patVal)) return false;
      }
      if (!q) return true;
      const haystack = [
        sp.slug,
        sp.title,
        sp.url,
        cur.human_notes || '',
        ...(cur.human_tags || []),
        ...(cur.mapped_patterns || []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderSpecimenList() {
    const items = getFilteredSpecimens();
    els.specimenVisibleCount.textContent = `${items.length} / ${state.specimens.length}`;

    if (items.length === 0) {
      els.specimenList.innerHTML = '<li class="list-empty">没有匹配的标本。</li>';
      return;
    }

    els.specimenList.innerHTML = items
      .map((sp) => {
        const cur = sp.curation || {};
        const pool = cur.pool_decision || 'archive_only';
        const tags = (cur.human_tags || []).slice(0, 2);
        const selected = sp.slug === state.selectedSlug;
        return `
          <li>
            <button type="button" class="specimen-row${selected ? ' is-selected' : ''}" data-slug="${escapeHtml(sp.slug)}">
              <div class="specimen-row-top">
                <span class="specimen-row-title">${escapeHtml(sp.title || sp.slug)}</span>
                <span class="pool-pill pool-${escapeHtml(pool)}">${escapeHtml(POOL_LABELS[pool] || pool)}</span>
              </div>
              <div class="specimen-row-slug">${escapeHtml(sp.slug)}</div>
              <div class="specimen-row-meta">
                <span class="mini-tag">${escapeHtml(LIFECYCLE_LABELS[cur.lifecycle] || cur.lifecycle || '候选')}</span>
                ${tags.map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join('')}
              </div>
            </button>
          </li>
        `;
      })
      .join('');
  }

  /* --- Side-by-Side Comparison --- */
  function setCompareMode(on) {
    state.compareMode = Boolean(on);
    if (els.btnCompareMode) {
      els.btnCompareMode.classList.toggle('is-active', state.compareMode);
      els.btnCompareMode.setAttribute('aria-pressed', String(state.compareMode));
    }
    if (state.compareMode) {
      syncCompareSelection();
      renderCompareView();
      if (window.innerWidth < 960) {
        setMobilePane('stage');
      }
    }
    renderStage();
  }

  function syncCompareSelection() {
    const slugs = state.specimens.map((s) => s.slug);
    if (slugs.length === 0) {
      state.compareSlugA = '';
      state.compareSlugB = '';
      return;
    }
    if (!state.compareSlugA || !slugs.includes(state.compareSlugA)) {
      state.compareSlugA = state.selectedSlug && slugs.includes(state.selectedSlug)
        ? state.selectedSlug
        : slugs[0];
    }
    if (!state.compareSlugB || !slugs.includes(state.compareSlugB)) {
      const other = slugs.find((s) => s !== state.compareSlugA);
      state.compareSlugB = other || slugs[0];
    }
  }

  function renderCompareColumn(container, slug) {
    if (!container) return;
    const sp = state.specimens.find((s) => s.slug === slug);
    if (!sp) {
      container.innerHTML = '<div class="capture-missing">暂无可对比标本。</div>';
      return;
    }
    const cur = sp.curation || {};
    const pool = cur.pool_decision || 'archive_only';
    const fold1 = sp.manifest?.files?.['1440_fold_1'];
    const patterns = cur.mapped_patterns || [];
    const tags = cur.human_tags || [];

    const imgBlock = fold1
      ? renderFigure(assetUrl(sp.slug, fold1), `${sp.title || sp.slug} · 1440 首屏`)
      : `<div class="capture-missing">该标本尚未采集 <code>1440 Fold 1</code> 截图。</div>`;

    container.innerHTML = `
      <div class="compare-meta-bar">
        <span class="pool-pill pool-${escapeHtml(pool)}">${escapeHtml(POOL_LABELS[pool] || pool)}</span>
        <button type="button" class="btn-link" data-compare-open="${escapeHtml(sp.slug)}">进入审阅 →</button>
      </div>
      ${imgBlock}
      <div class="compare-notes">${
        cur.human_notes
          ? escapeHtml(cur.human_notes)
          : '<span class="count-meta">暂无一句话判断</span>'
      }</div>
      <div class="compare-chips">
        ${
          patterns.length
            ? patterns.map((pid) => `<span class="mini-tag">${escapeHtml(getPatternName(pid))}</span>`).join('')
            : '<span class="count-meta">无关联模式</span>'
        }
        ${tags.map((t) => `<span class="mini-tag">#${escapeHtml(t)}</span>`).join('')}
      </div>
    `;
  }

  function renderCompareView() {
    if (!els.compareSelectA || !els.compareSelectB) return;
    const optionsHtml = state.specimens
      .map((sp) => {
        const pool = sp.curation?.pool_decision || 'archive_only';
        return `<option value="${escapeHtml(sp.slug)}">${escapeHtml(sp.title || sp.slug)} · ${escapeHtml(POOL_LABELS[pool] || pool)}</option>`;
      })
      .join('');
    els.compareSelectA.innerHTML = optionsHtml || '<option value="">无标本</option>';
    els.compareSelectB.innerHTML = optionsHtml || '<option value="">无标本</option>';
    if (state.compareSlugA) els.compareSelectA.value = state.compareSlugA;
    if (state.compareSlugB) els.compareSelectB.value = state.compareSlugB;
    renderCompareColumn(els.compareBodyA, state.compareSlugA);
    renderCompareColumn(els.compareBodyB, state.compareSlugB);
  }

  /* --- Rendering: Center Stage --- */
  function renderStage() {
    if (state.compareMode) {
      els.stageEmpty.hidden = true;
      els.stageActive.hidden = true;
      if (els.stageCompare) els.stageCompare.hidden = false;
      return;
    }
    if (els.stageCompare) els.stageCompare.hidden = true;

    if (!state.detail) {
      els.stageEmpty.hidden = false;
      els.stageActive.hidden = true;
      return;
    }
    els.stageEmpty.hidden = true;
    els.stageActive.hidden = false;

    const { summary, manifest, curation, rendered_html_bytes: htmlBytes } = state.detail;
    const hasCuration = Boolean(curation);
    const decision = state.draft?.pool_decision || 'archive_only';

    const fullTitle = summary.title || summary.slug;
    els.stageTitle.textContent = fullTitle;
    els.stageTitle.title = fullTitle;
    els.stageSlug.textContent = summary.slug;
    const rawUrl = summary.url || '';
    els.stageUrl.textContent = rawUrl || '—';
    els.stageUrl.href = isSafeHttpUrl(rawUrl) ? rawUrl.trim() : '#';

    const metaParts = [];
    if (manifest?.captured_at) metaParts.push(`采集 ${formatShortTime(manifest.captured_at)}`);
    if (htmlBytes) metaParts.push(`DOM ${formatBytes(htmlBytes)}`);
    if (!summary.has_capture) metaParts.push('尚未采集截图');
    els.stageCaptureMeta.textContent = metaParts.join(' · ');

    document.querySelectorAll('.pool-btn').forEach((btn) => {
      const isActive = hasCuration && btn.dataset.decision === decision;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
      btn.disabled = !hasCuration;
    });

    els.viewTabs.querySelectorAll('.view-tab').forEach((tab) => {
      const isActive = tab.dataset.view === state.activeView;
      tab.classList.toggle('is-active', isActive);
      tab.setAttribute('aria-selected', String(isActive));
    });

    renderStageBody();
  }

  function assetUrl(slug, relPath) {
    return `/specimen-asset/${encodeURIComponent(slug)}/capture/${relPath}`;
  }

  function getDiscoveryContext(detail) {
    const fromSummary = detail.summary?.discovery_context || detail.curation?.discovery_context;
    if (typeof fromSummary === 'string' && fromSummary.trim()) return fromSummary.trim();
    if (fromSummary && typeof fromSummary === 'object') {
      const parts = [fromSummary.focus, fromSummary.note].filter(Boolean);
      if (parts.length) return parts.join(' · ');
    }
    const slug = detail.summary?.slug;
    const matchedInbox = state.inbox.find((i) => i.slug === slug);
    if (matchedInbox) {
      const parts = [matchedInbox.focus, matchedInbox.note].filter(Boolean);
      if (parts.length) return parts.join(' · ');
    }
    return '';
  }

  function renderAgentBriefBar(detail) {
    const ts = detail.teardown_summary || {};
    const takeaways = Array.isArray(ts.takeaways) ? ts.takeaways.slice(0, 3) : [];
    const suggestedTags = Array.isArray(ts.suggested_tags) ? ts.suggested_tags : [];
    const discoveryCtx = getDiscoveryContext(detail);
    const stale = Boolean(detail.teardown_stale);
    const currentTags = state.draft?.human_tags || [];
    const disabledAttr = detail.curation ? '' : ' disabled';

    const hasContent = discoveryCtx || takeaways.length > 0 || suggestedTags.length > 0 || stale;
    if (!hasContent) {
      return `
        <div class="agent-brief-bar" id="agent-brief-bar">
          <div class="agent-brief-top">
            <span class="agent-brief-kicker">AGENT 速览</span>
            <span class="meta-text">暂无解剖摘要，可在「Agent 解剖」查看或运行隔离解剖</span>
          </div>
        </div>
      `;
    }

    return `
      <div class="agent-brief-bar" id="agent-brief-bar">
        <div class="agent-brief-top">
          <span class="agent-brief-kicker">AGENT 速览</span>
          ${stale ? '<span class="stale-badge">解剖已过期 · 建议重跑</span>' : ''}
        </div>
        ${
          discoveryCtx
            ? `<div class="brief-context"><strong>收藏初衷：</strong>${escapeHtml(discoveryCtx)}</div>`
            : ''
        }
        ${
          takeaways.length > 0
            ? `<ul class="brief-takeaways">${takeaways.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>`
            : ''
        }
        ${
          suggestedTags.length > 0
            ? `<div class="brief-suggested-tags">
                <span class="meta-text">建议标签：</span>
                ${suggestedTags
                  .map((tag) => {
                    const applied = currentTags.includes(tag);
                    return `<button type="button" class="suggest-tag-pill${applied ? ' is-applied' : ''}" data-suggest-tag="${escapeHtml(tag)}"${disabledAttr}>${applied ? '✓ ' : '+ '}${escapeHtml(tag)}</button>`;
                  })
                  .join('')}
              </div>`
            : ''
        }
      </div>
    `;
  }

  function renderStageBody() {
    const { summary, manifest, semantics, teardown_md: teardownMd, rendered_html_bytes: htmlBytes } = state.detail;
    const files = manifest?.files || {};
    const slug = summary.slug;
    const briefBar = renderAgentBriefBar(state.detail);

    if (state.activeView === 'desktop-folds') {
      const keys = [
        ['1440_fold_1', '1440 × 900 · Fold 1 (首屏 0px)'],
        ['1440_fold_2', '1440 × 900 · Fold 2 (第二屏 900px)'],
        ['1440_fold_3', '1440 × 900 · Fold 3 (第三屏 1800px)'],
      ].filter(([k]) => Boolean(files[k]));
      if (keys.length === 0) {
        els.stageBody.innerHTML = briefBar + renderCaptureMissing(slug);
        return;
      }
      els.stageBody.innerHTML = `${briefBar}<div class="folds-stack">${keys
        .map(([k, label]) => renderFigure(assetUrl(slug, files[k]), label))
        .join('')}</div>`;
      return;
    }

    if (state.activeView === 'desktop-full') {
      if (!files['1440_full']) {
        els.stageBody.innerHTML = briefBar + renderCaptureMissing(slug);
        return;
      }
      const h = manifest?.viewports?.desktop?.scroll_height;
      const label = h ? `1440 全页长图 (高度 ${h}px)` : '1440 全页长图';
      els.stageBody.innerHTML = briefBar + renderFigure(assetUrl(slug, files['1440_full']), label);
      return;
    }

    if (state.activeView === 'mobile-folds') {
      const keys = [
        ['390_fold_1', '390 × 844 · Fold 1'],
        ['390_fold_2', '390 × 844 · Fold 2'],
        ['390_fold_3', '390 × 844 · Fold 3'],
      ].filter(([k]) => Boolean(files[k]));
      if (keys.length === 0) {
        els.stageBody.innerHTML = briefBar + renderCaptureMissing(slug);
        return;
      }
      els.stageBody.innerHTML = `${briefBar}<div class="mobile-folds-grid">${keys
        .map(([k, label]) => renderFigure(assetUrl(slug, files[k]), label))
        .join('')}</div>`;
      return;
    }

    if (state.activeView === 'mobile-full') {
      if (!files['390_full']) {
        els.stageBody.innerHTML = briefBar + renderCaptureMissing(slug);
        return;
      }
      const h = manifest?.viewports?.mobile?.scroll_height;
      const label = h ? `390 手机全页长图 (高度 ${h}px)` : '390 手机全页长图';
      els.stageBody.innerHTML = `${briefBar}<div class="mobile-full-frame">${renderFigure(assetUrl(slug, files['390_full']), label)}</div>`;
      return;
    }

    if (state.activeView === 'semantics') {
      if (!semantics) {
        els.stageBody.innerHTML = '<div class="capture-missing">未找到 <code>capture/semantics.json</code>，请先执行采集脚本。</div>';
        return;
      }
      els.stageBody.innerHTML = renderSemanticsView(semantics, htmlBytes);
      return;
    }

    if (state.activeView === 'teardown') {
      if (!teardownMd || !teardownMd.trim()) {
        els.stageBody.innerHTML = '<div class="capture-missing">尚未生成 <code>teardown.md</code>。可派发隔离解剖子 Agent 对当前标本进行结构与视觉解剖。</div>';
        return;
      }
      els.stageBody.innerHTML = `<article class="markdown-body">${renderMarkdown(teardownMd)}</article>`;
    }
  }

  function renderCaptureMissing(slug) {
    return `<div class="capture-missing">当前标本 <code>${escapeHtml(slug)}</code> 暂无该视图截图。可使用 <code>scripts/capture_specimen.mjs</code> 采集后刷新查看。</div>`;
  }

  function renderFigure(src, caption) {
    return `
      <figure class="screen-figure">
        <figcaption><span>${escapeHtml(caption)}</span><span>点击放大</span></figcaption>
        <img src="${escapeHtml(src)}" alt="${escapeHtml(caption)}" loading="lazy" data-lightbox-src="${escapeHtml(src)}" data-lightbox-caption="${escapeHtml(caption)}">
      </figure>
    `;
  }

  function renderSemanticsView(sem, htmlBytes) {
    const t = sem.telemetry || {};
    const headings = sem.headings || [];
    const landmarks = sem.landmarks || [];
    const actions = sem.primary_actions || [];
    const aria = sem.aria_snapshot || '';

    const colorCell = (val) => {
      if (!val) return '—';
      const trimmed = String(val).trim();
      const swatch = SAFE_CSS_COLOR_RE.test(trimmed)
        ? `<span class="color-swatch" style="background:${escapeHtml(trimmed)}"></span>`
        : '';
      return `${swatch}<span>${escapeHtml(trimmed)}</span>`;
    };

    const telemetryHtml = `
      <div class="sem-section">
        <h3 class="sem-title">Telemetry · 页面与首屏指标</h3>
        <div class="telemetry-grid">
          <div class="telemetry-cell"><div class="telemetry-k">H1 Font / Size</div><div class="telemetry-v">${escapeHtml(t.h1_font_size || '—')} · ${escapeHtml((t.h1_font || '').split(',')[0] || '—')}</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Body Font / Size</div><div class="telemetry-v">${escapeHtml(t.body_font_size || '—')} · ${escapeHtml((t.body_font || '').split(',')[0] || '—')}</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Background</div><div class="telemetry-v">${colorCell(t.body_bg)}</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Foreground</div><div class="telemetry-v">${colorCell(t.body_color)}</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">First-Fold Words / CTAs</div><div class="telemetry-v">${escapeHtml(t.first_fold_word_count ?? '—')} 词 / ${escapeHtml(t.first_fold_cta_count ?? '—')} CTA</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Reduced Motion CSS</div><div class="telemetry-v">${t.has_reduced_motion_css ? 'Yes' : 'No'}</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Images / SVGs</div><div class="telemetry-v">${escapeHtml(t.img_count ?? 0)} img · ${escapeHtml(t.svg_count ?? 0)} svg</div></div>
          <div class="telemetry-cell"><div class="telemetry-k">Rendered HTML</div><div class="telemetry-v">${escapeHtml(formatBytes(htmlBytes))}</div></div>
        </div>
      </div>
    `;

    const headingsHtml = `
      <div class="sem-section">
        <h3 class="sem-title">H1–H3 大纲 (${headings.length})</h3>
        ${
          headings.length
            ? `<ul class="outline-list">${headings
                .map(
                  (h) => `
                <li class="outline-item level-${escapeHtml(h.level)}">
                  <span class="level-tag${h.level === 'H1' ? ' is-h1' : ''}">${escapeHtml(h.level)}</span>
                  <span>${escapeHtml(h.text)}</span>
                </li>
              `
                )
                .join('')}</ul>`
            : '<div class="list-empty">无 H1–H3 标题。</div>'
        }
      </div>
    `;

    const landmarksHtml = `
      <div class="sem-section">
        <h3 class="sem-title">Landmarks (${landmarks.length})</h3>
        ${
          landmarks.length
            ? `<div class="landmark-chips">${landmarks
                .slice(0, 30)
                .map((lm) => {
                  const lbl = lm.aria_label ? ` (${lm.aria_label})` : '';
                  return `<span class="landmark-chip">${escapeHtml(lm.role || lm.tag)}${escapeHtml(lbl)}</span>`;
                })
                .join('')}</div>`
            : '<div class="list-empty">未检测到语义地标。</div>'
        }
      </div>
    `;

    const actionsHtml = `
      <div class="sem-section">
        <h3 class="sem-title">首屏主行动 (${actions.length})</h3>
        ${
          actions.length
            ? `<div class="action-table-wrap"><table class="data-table"><thead><tr><th>标签</th><th>文案</th><th>链接</th><th>位置</th></tr></thead><tbody>${actions
                .map((a) => {
                  const rect = a.rect ? `${a.rect.x},${a.rect.y} (${a.rect.w}×${a.rect.h})` : '—';
                  return `<tr><td><code>${escapeHtml(a.tag)}</code></td><td>${escapeHtml(a.text)}</td><td><code>${escapeHtml(a.href || '—')}</code></td><td><code>${escapeHtml(rect)}</code></td></tr>`;
                })
                .join('')}</tbody></table></div>`
            : '<div class="list-empty">首屏未检测到可见按钮或链接。</div>'
        }
      </div>
    `;

    const ariaHtml = `
      <div class="sem-section">
        <details class="aria-drawer">
          <summary>展开 ARIA 可访问性树快照 (${aria.length} 字符)</summary>
          <pre class="aria-pre">${escapeHtml(aria || '(empty)')}</pre>
        </details>
      </div>
    `;

    return telemetryHtml + headingsHtml + landmarksHtml + actionsHtml + ariaHtml;
  }

  /* --- Lightweight Markdown Renderer (Safe, Escaped) --- */
  function renderInlineMd(text) {
    let s = escapeHtml(text);
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000MDTOK${idx}\u0000`;
    };
    s = s.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_, label, href) => {
      const renderedLabel = label.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      return stash(`<a href="${href}" target="_blank" rel="noopener noreferrer">${renderedLabel}</a>`);
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\u0000MDTOK(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] ?? '');
    return s;
  }

  function renderMarkdown(md) {
    const lines = String(md).replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (trimmed.startsWith('```')) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        out.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        out.push('<hr>');
        i++;
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        // Map markdown H1/H2/H3 -> H3/H4/H4 under <h2 id="stage-title"> to preserve heading hierarchy
        const tag = hMatch[1].length === 1 ? 'h3' : 'h4';
        out.push(`<${tag}>${renderInlineMd(hMatch[2])}</${tag}>`);
        i++;
        continue;
      }

      if (trimmed.startsWith('>')) {
        const qLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        out.push(`<blockquote>${renderInlineMd(qLines.join(' '))}</blockquote>`);
        continue;
      }

      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|?[\s:-]+\|/.test(lines[i + 1].trim())) {
        const parseRow = (row) =>
          row
            .trim()
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((c) => c.trim());
        const headers = parseRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        out.push(
          `<div class="md-table-wrap"><table class="data-table"><thead><tr>${headers
            .map((h) => `<th>${renderInlineMd(h)}</th>`)
            .join('')}</tr></thead><tbody>${rows
            .map((r) => `<tr>${r.map((c) => `<td>${renderInlineMd(c)}</td>`).join('')}</tr>`)
            .join('')}</tbody></table></div>`
        );
        continue;
      }

      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInlineMd(lines[i].trim().replace(/^[-*]\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,3}\s|[-*]\s|>|```|---+|\|)/.test(lines[i].trim())
      ) {
        pLines.push(lines[i].trim());
        i++;
      }
      out.push(`<p>${renderInlineMd(pLines.join(' '))}</p>`);
    }
    return out.join('\n');
  }

  /* --- Rendering: Right Inspector --- */
  function renderInspector() {
    if (!state.detail || !state.draft) {
      els.inspectorEmpty.hidden = false;
      els.curationForm.hidden = true;
      return;
    }
    els.inspectorEmpty.hidden = true;
    els.curationForm.hidden = false;

    const hasCuration = Boolean(state.detail.curation);
    const cur = state.detail.curation || {};
    const useCount = cur.usage?.use_count ?? 0;
    els.inspectorUsage.textContent = `抽签 ${useCount} 次`;

    if (els.curationMissingNote) {
      els.curationMissingNote.hidden = hasCuration;
    }

    els.fieldQuality.value = state.draft.quality_profile;
    els.fieldLifecycle.value = state.draft.lifecycle;
    els.fieldAllowRef.checked = Boolean(state.draft.allow_as_explore_ref);
    els.notesInput.value = state.draft.human_notes;

    els.fieldQuality.disabled = !hasCuration;
    els.fieldLifecycle.disabled = !hasCuration;
    els.fieldAllowRef.disabled = !hasCuration;
    els.tagInput.disabled = !hasCuration;
    els.btnAddTag.disabled = !hasCuration;
    els.notesInput.disabled = !hasCuration;
    els.patternSearchInput.disabled = !hasCuration;
    els.btnSaveCuration.disabled = !hasCuration;

    renderTagsEditor();
    renderPatternsEditor();
    updateDirtyUI();
  }

  function renderTagsEditor() {
    const tags = state.draft.human_tags;
    const disabledAttr = state.detail?.curation ? '' : ' disabled';
    if (tags.length === 0) {
      els.activeTags.innerHTML = '<span class="count-meta">暂无标签</span>';
    } else {
      els.activeTags.innerHTML = tags
        .map(
          (t) =>
            `<span class="tag-chip"><span>${escapeHtml(t)}</span><button type="button" data-remove-tag="${escapeHtml(t)}" aria-label="移除 ${escapeHtml(t)}"${disabledAttr}>×</button></span>`
        )
        .join('');
    }

    els.presetTags.innerHTML = PRESET_TAGS.map((t) => {
      const active = tags.includes(t);
      return `<button type="button" class="preset-chip${active ? ' is-selected' : ''}" data-preset-tag="${escapeHtml(t)}"${disabledAttr}>${escapeHtml(t)}</button>`;
    }).join('');
  }

  function renderPatternsEditor() {
    const selected = state.draft.mapped_patterns;
    const disabledAttr = state.detail?.curation ? '' : ' disabled';
    els.patternsSelectedCount.textContent = `${selected.length} 项`;

    if (selected.length === 0) {
      els.activePatterns.innerHTML = '<span class="count-meta">暂无关联模式</span>';
    } else {
      els.activePatterns.innerHTML = selected
        .map(
          (pid) =>
            `<span class="pattern-chip" title="${escapeHtml(pid)}"><span>${escapeHtml(getPatternName(pid))}</span><button type="button" data-remove-pattern="${escapeHtml(pid)}" aria-label="移除模式 ${escapeHtml(getPatternName(pid))}"${disabledAttr}>×</button></span>`
        )
        .join('');
    }
    renderPatternDropdown();
  }

  function renderPatternDropdown() {
    if (!els.patternDropdown || !state.draft) return;
    const q = (els.patternSearchInput?.value || '').trim().toLowerCase();
    const selectedSet = new Set(state.draft.mapped_patterns);
    const matches = state.patterns.filter((p) => {
      if (selectedSet.has(p.id)) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
      );
    });

    if (matches.length === 0) {
      els.patternDropdown.innerHTML = '<div class="list-empty" style="padding:8px 10px">无更多匹配模式</div>';
      return;
    }

    els.patternDropdown.innerHTML = matches
      .slice(0, 12)
      .map((p) => {
        const stages = (p.serves_stage || []).join('/');
        return `
          <button type="button" class="pattern-dropdown-item" role="option" data-add-pattern="${escapeHtml(p.id)}">
            <span class="pattern-option-name">${escapeHtml(p.name)}</span>
            <span class="pattern-option-meta">${escapeHtml(p.id)}${stages ? ` · ${escapeHtml(stages)}` : ''}</span>
          </button>
        `;
      })
      .join('');
  }

  function markDirty() {
    if (!state.detail?.curation) return;
    state.dirty = true;
    updateDirtyUI();
    setSaveStatus('有未保存修改', 'dirty');
  }

  function addTagFromInput() {
    if (!state.draft || !state.detail?.curation) return;
    const raw = els.tagInput.value.trim();
    if (!raw) return;
    const parts = raw.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    let added = false;
    for (const t of parts) {
      if (!state.draft.human_tags.includes(t)) {
        state.draft.human_tags.push(t);
        added = true;
      }
    }
    els.tagInput.value = '';
    if (added) {
      renderTagsEditor();
      renderStageBody();
      markDirty();
    }
  }

  function toggleTag(tag) {
    if (!state.draft || !state.detail?.curation) return;
    if (state.draft.human_tags.includes(tag)) {
      state.draft.human_tags = state.draft.human_tags.filter((t) => t !== tag);
    } else {
      state.draft.human_tags.push(tag);
    }
    renderTagsEditor();
    renderStageBody();
    markDirty();
  }

  /* --- Mutations & Clipboard --- */
  async function handleInboxSubmit(e) {
    e.preventDefault();
    const url = els.inboxUrl.value.trim();
    if (!url) return;
    setInlineStatus(els.inboxFeedback, '提交中…');
    try {
      const rec = await apiFetch('/api/inbox', {
        method: 'POST',
        body: JSON.stringify({
          url,
          note: els.inboxNote.value.trim(),
        }),
      });
      els.inboxUrl.value = '';
      els.inboxNote.value = '';
      setInlineStatus(els.inboxFeedback, `已加入 ${rec.slug}`);
      await refreshState({ preserveSelection: true });
    } catch (err) {
      setInlineStatus(els.inboxFeedback, err.message, 'error');
    }
  }

  async function handleInboxSkip(id) {
    try {
      await apiFetch(`/api/inbox/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'skipped' }),
      });
      await refreshState({ preserveSelection: true });
    } catch (err) {
      setInlineStatus(els.inboxFeedback, err.message, 'error');
    }
  }

  async function handleInboxRetry(id) {
    try {
      await apiFetch(`/api/inbox/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'pending', force: true }),
      });
      setInlineStatus(els.inboxFeedback, '已重置为待探索');
      await refreshState({ preserveSelection: true });
    } catch (err) {
      setInlineStatus(els.inboxFeedback, err.message, 'error');
    }
  }

  async function handleInboxDelete(id) {
    try {
      const res = await apiFetch(`/api/inbox/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.stats) {
        state.stats = res.stats;
        renderStats();
      }
      setInlineStatus(els.inboxFeedback, '已删除');
      await refreshState({ preserveSelection: true });
    } catch (err) {
      setInlineStatus(els.inboxFeedback, err.message, 'error');
    }
  }

  async function handleCopyAgentQueue() {
    const pending = state.inbox.filter((i) => i.status === 'pending');
    const lines = [
      '请处理产品官网标本待探索队列：',
      '1. 运行 `python3 scripts/specimen_store.py inbox list --status pending` 查看待探索网站；',
      '2. 对每条待探索网站执行采集脚本 `node scripts/capture_specimen.mjs <url> --slug <slug>` 并初始化 `curation.json`；',
      '3. 派发隔离解剖子 Agent 阅读截图与 `semantics.json`，生成 `teardown.md` 并更新 inbox 状态为 `analyzed`。',
    ];
    if (pending.length > 0) {
      lines.push('');
      lines.push(`当前待探索 (${pending.length} 条)：`);
      pending.slice(0, 6).forEach((item) => {
        const note = [item.focus, item.note].filter(Boolean).join(' · ');
        lines.push(`- ${item.slug}: ${item.url}${note ? ` （${note}）` : ''}`);
      });
    }
    const ok = await copyToClipboard(lines.join('\n'));
    setInlineStatus(els.inboxFeedback, ok ? '已复制' : '复制失败，请手动复制', ok ? '' : 'error');
  }

  async function handleCopyAgentBrief() {
    if (!state.detail) return;
    const text = state.detail.agent_brief || `${state.detail.summary?.title || state.selectedSlug}\n${state.detail.summary?.url || ''}`;
    const ok = await copyToClipboard(text);
    setInlineStatus(els.poolFeedback, ok ? '已复制' : '复制失败', ok ? '' : 'error');
  }

  async function handlePoolDecision(decision) {
    if (!state.selectedSlug || !state.draft || !state.detail?.curation) return;
    const slug = state.selectedSlug;
    setInlineStatus(els.poolFeedback, '保存中…');
    try {
      const updated = await apiFetch(`/api/specimens/${encodeURIComponent(slug)}/curation`, {
        method: 'PATCH',
        body: JSON.stringify({ pool_decision: decision }),
      });
      state.draft.pool_decision = updated.pool_decision;
      if (state.detail) state.detail.curation = updated;
      if (updated._stats) {
        state.stats = updated._stats;
        renderStats();
      }
      setInlineStatus(els.poolFeedback, `已保存至${POOL_LABELS[decision] || decision} · ${nowClock()}`);
      await refreshSummaryOnly();
      renderStage();
    } catch (err) {
      setInlineStatus(els.poolFeedback, err.message, 'error');
    }
  }

  async function handleSaveCuration(e) {
    e.preventDefault();
    if (!state.selectedSlug || !state.draft || !state.detail?.curation) return;
    if (els.tagInput.value.trim()) {
      addTagFromInput();
    }
    const slug = state.selectedSlug;
    els.btnSaveCuration.disabled = true;
    setSaveStatus('保存中…');
    try {
      // Explicitly omit pool_decision so saving notes alone never stamps curated_at
      const payload = {
        lifecycle: state.draft.lifecycle,
        quality_profile: state.draft.quality_profile,
        allow_as_explore_ref: state.draft.allow_as_explore_ref,
        human_tags: state.draft.human_tags,
        human_notes: state.draft.human_notes,
        mapped_patterns: state.draft.mapped_patterns,
      };
      const updated = await apiFetch(`/api/specimens/${encodeURIComponent(slug)}/curation`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      state.detail.curation = updated;
      if (updated._stats) {
        state.stats = updated._stats;
        renderStats();
      }
      state.dirty = false;
      updateDirtyUI();
      setSaveStatus(`已保存 · ${nowClock()}`, 'saved');
      await refreshSummaryOnly();
      renderStage();
    } catch (err) {
      setSaveStatus(`保存失败：${err.message}`, 'error');
    } finally {
      els.btnSaveCuration.disabled = !state.detail?.curation;
    }
  }

  async function refreshSummaryOnly() {
    const data = await apiFetch('/api/state');
    state.inbox = data.inbox || [];
    state.specimens = data.specimens || [];
    state.stats = data.stats || state.stats;
    renderStats();
    renderInbox();
    renderFacetFilterOptions();
    renderSpecimenList();
  }

  async function openRollPreview() {
    els.rollBody.innerHTML = '<div class="list-empty">抽签中…</div>';
    els.rollDialog.showModal();
    try {
      const res = await apiFetch('/api/specimens/roll', {
        method: 'POST',
        body: JSON.stringify({ count: 3, pool: 'in_pool' }),
      });
      const items = res.items || [];
      if (items.length === 0) {
        els.rollBody.innerHTML = '<div class="list-empty">抽签池为空。请先将优质标本拍板为「进入抽签池」。</div>';
        return;
      }
      els.rollBody.innerHTML = items
        .map((it) => {
          const cur = it.curation || {};
          const tags = (cur.human_tags || []).map((t) => `<span class="mini-tag">${escapeHtml(t)}</span>`).join(' ');
          return `
            <div class="roll-item">
              <div>
                <strong>${escapeHtml(it.title || it.slug)}</strong>
                <div class="specimen-row-slug">${escapeHtml(it.slug)} · ${escapeHtml(QUALITY_LABELS[cur.quality_profile] || '未评估')} · ${escapeHtml(LIFECYCLE_LABELS[cur.lifecycle] || '候选')} · 已用 ${cur.usage?.use_count ?? 0} 次</div>
                ${cur.human_notes ? `<div class="inbox-sub" style="white-space:normal;margin-top:4px">${escapeHtml(cur.human_notes)}</div>` : ''}
                <div class="specimen-row-meta">${tags}</div>
              </div>
              <button type="button" class="btn-ghost" data-jump-slug="${escapeHtml(it.slug)}">查看</button>
            </div>
          `;
        })
        .join('');
    } catch (err) {
      els.rollBody.innerHTML = `<div class="list-empty">抽签失败：${escapeHtml(err.message)}</div>`;
    }
  }

  /* --- Event Wiring --- */
  function bindEvents() {
    if (els.mobilePaneNav) {
      els.mobilePaneNav.addEventListener('click', (e) => {
        const btn = e.target.closest('.mobile-pane-btn');
        if (!btn) return;
        setMobilePane(btn.dataset.pane);
      });
    }

    els.inboxForm.addEventListener('submit', handleInboxSubmit);
    els.btnRefresh.addEventListener('click', () => refreshState({ preserveSelection: true }));
    els.btnRollPreview.addEventListener('click', openRollPreview);
    els.rollClose.addEventListener('click', () => els.rollDialog.close());

    if (els.btnCompareMode) {
      els.btnCompareMode.addEventListener('click', () => setCompareMode(!state.compareMode));
    }
    if (els.btnExitCompare) {
      els.btnExitCompare.addEventListener('click', () => setCompareMode(false));
    }
    if (els.compareSelectA) {
      els.compareSelectA.addEventListener('change', (e) => {
        state.compareSlugA = e.target.value;
        renderCompareColumn(els.compareBodyA, state.compareSlugA);
      });
    }
    if (els.compareSelectB) {
      els.compareSelectB.addEventListener('change', (e) => {
        state.compareSlugB = e.target.value;
        renderCompareColumn(els.compareBodyB, state.compareSlugB);
      });
    }
    if (els.stageCompare) {
      els.stageCompare.addEventListener('click', (e) => {
        const openBtn = e.target.closest('[data-compare-open]');
        if (openBtn) {
          selectSpecimen(openBtn.dataset.compareOpen);
          return;
        }
        const img = e.target.closest('img[data-lightbox-src]');
        if (img) {
          openLightbox(img.dataset.lightboxSrc, img.dataset.lightboxCaption);
        }
      });
    }

    if (els.btnCopyAgentQueue) {
      els.btnCopyAgentQueue.addEventListener('click', handleCopyAgentQueue);
    }
    if (els.btnCopyAgentBrief) {
      els.btnCopyAgentBrief.addEventListener('click', handleCopyAgentBrief);
    }
    if (els.btnNextSpecimen) {
      els.btnNextSpecimen.addEventListener('click', () => stepSpecimen(1));
    }

    els.rollBody.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-jump-slug]');
      if (!btn) return;
      els.rollDialog.close();
      selectSpecimen(btn.dataset.jumpSlug);
    });

    els.toggleInboxAll.addEventListener('click', () => {
      state.showAllInbox = !state.showAllInbox;
      renderInbox();
    });

    els.inboxList.addEventListener('click', (e) => {
      const jumpBtn = e.target.closest('[data-jump-specimen]');
      if (jumpBtn) {
        selectSpecimen(jumpBtn.dataset.jumpSpecimen);
        return;
      }
      const retryBtn = e.target.closest('[data-retry-id]');
      if (retryBtn) {
        handleInboxRetry(retryBtn.dataset.retryId);
        return;
      }
      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) {
        handleInboxDelete(delBtn.dataset.deleteId);
        return;
      }
      const skipBtn = e.target.closest('[data-skip-id]');
      if (skipBtn) {
        handleInboxSkip(skipBtn.dataset.skipId);
      }
    });

    els.poolFilterTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.filter-tab');
      if (!tab) return;
      state.poolFilter = tab.dataset.pool;
      els.poolFilterTabs.querySelectorAll('.filter-tab').forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });
      renderSpecimenList();
    });

    els.specimenSearch.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderSpecimenList();
    });

    if (els.specimenFacetFilter) {
      els.specimenFacetFilter.addEventListener('change', (e) => {
        state.facetFilter = e.target.value;
        renderSpecimenList();
      });
    }

    els.specimenList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-slug]');
      if (!btn) return;
      selectSpecimen(btn.dataset.slug);
    });

    document.querySelectorAll('.pool-btn').forEach((btn) => {
      btn.addEventListener('click', () => handlePoolDecision(btn.dataset.decision));
    });

    els.viewTabs.addEventListener('click', (e) => {
      const tab = e.target.closest('.view-tab');
      if (!tab) return;
      state.activeView = tab.dataset.view;
      renderStage();
    });

    els.stageBody.addEventListener('click', (e) => {
      const sugBtn = e.target.closest('[data-suggest-tag]');
      if (sugBtn) {
        toggleTag(sugBtn.dataset.suggestTag);
        return;
      }
      const img = e.target.closest('img[data-lightbox-src]');
      if (!img) return;
      openLightbox(img.dataset.lightboxSrc, img.dataset.lightboxCaption);
    });

    const closeLightbox = () => {
      els.lightbox.close();
      els.lightboxCanvas.replaceChildren();
    };
    els.lightboxClose.addEventListener('click', closeLightbox);
    els.lightbox.addEventListener('click', (e) => {
      if (e.target === els.lightbox) closeLightbox();
    });

    els.curationForm.addEventListener('submit', handleSaveCuration);

    els.fieldQuality.addEventListener('change', (e) => {
      state.draft.quality_profile = e.target.value;
      markDirty();
    });

    els.fieldLifecycle.addEventListener('change', (e) => {
      state.draft.lifecycle = e.target.value;
      markDirty();
    });

    els.fieldAllowRef.addEventListener('change', (e) => {
      state.draft.allow_as_explore_ref = e.target.checked;
      markDirty();
    });

    els.notesInput.addEventListener('input', (e) => {
      state.draft.human_notes = e.target.value;
      markDirty();
    });

    els.btnAddTag.addEventListener('click', addTagFromInput);
    els.tagInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTagFromInput();
      }
    });

    els.activeTags.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-tag]');
      if (!btn || !state.draft) return;
      const tag = btn.dataset.removeTag;
      state.draft.human_tags = state.draft.human_tags.filter((t) => t !== tag);
      renderTagsEditor();
      renderStageBody();
      markDirty();
    });

    els.presetTags.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-preset-tag]');
      if (!btn || !state.draft) return;
      toggleTag(btn.dataset.presetTag);
    });

    els.activePatterns.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-remove-pattern]');
      if (!btn || !state.draft) return;
      const pid = btn.dataset.removePattern;
      state.draft.mapped_patterns = state.draft.mapped_patterns.filter((p) => p !== pid);
      renderPatternsEditor();
      markDirty();
    });

    els.patternSearchInput.addEventListener('focus', () => {
      renderPatternDropdown();
      els.patternDropdown.hidden = false;
    });

    els.patternSearchInput.addEventListener('input', () => {
      renderPatternDropdown();
      els.patternDropdown.hidden = false;
    });

    els.patternDropdown.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add-pattern]');
      if (!btn || !state.draft) return;
      const pid = btn.dataset.addPattern;
      if (!state.draft.mapped_patterns.includes(pid)) {
        state.draft.mapped_patterns.push(pid);
        markDirty();
      }
      els.patternSearchInput.value = '';
      renderPatternsEditor();
      els.patternDropdown.hidden = true;
    });

    document.addEventListener('click', (e) => {
      if (els.patternPicker && !els.patternPicker.contains(e.target)) {
        els.patternDropdown.hidden = true;
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (els.lightbox?.open || els.rollDialog?.open) return;
      const tag = (e.target?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
        return;
      }
      if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        stepSpecimen(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        stepSpecimen(-1);
      }
    });
  }

  function openLightbox(src, caption) {
    if (!src) return;
    const big = document.createElement('img');
    big.src = src;
    big.alt = caption || '标本放大截图';
    els.lightboxCanvas.replaceChildren(big);
    els.lightboxCaption.textContent = caption || '';
    els.lightbox.showModal();
  }

  bindEvents();
  refreshState({ preserveSelection: false }).catch((err) => {
    setInlineStatus(els.inboxFeedback, `加载失败：${err.message}`, 'error');
  });
})();
