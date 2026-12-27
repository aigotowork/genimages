/**
 * DataSource Adapter Layer
 * All network / persistence I/O is strictly isolated here.
 * Views and store selectors never call fetch() directly.
 */

const LOCAL_CAL_KEY = 'taste-atelier:local-calibrations:v1';

function readLocalCalibrations() {
  try {
    const raw = window.localStorage.getItem(LOCAL_CAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalCalibrations(list) {
  try {
    window.localStorage.setItem(LOCAL_CAL_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

function mergeLocalCalibrations(workspace) {
  const localItems = readLocalCalibrations();
  if (!localItems.length || !workspace || !workspace.knowledge) {
    return workspace;
  }
  const existingIds = new Set((workspace.knowledge.calibrations || []).map((c) => c.id));
  const extras = localItems.filter((c) => !existingIds.has(c.id));
  if (!extras.length) return workspace;
  return {
    ...workspace,
    counts: {
      ...(workspace.counts || {}),
      calibrations: (workspace.knowledge.calibrations || []).length + extras.length,
    },
    knowledge: {
      ...workspace.knowledge,
      calibrations: [...(workspace.knowledge.calibrations || []), ...extras],
    },
  };
}

/**
 * Base DataSource contract.
 */
export class DataSource {
  constructor(mode) {
    this.mode = mode;
  }
  canMutate() {
    return false;
  }
  async loadWorkspace() {
    throw new Error('DataSource.loadWorkspace() not implemented');
  }
  async rebuild() {
    return this.loadWorkspace();
  }
  async submitCalibration(_payload) {
    throw new Error('DataSource.submitCalibration() not implemented');
  }
  async curateProposal(_payload) {
    throw new Error('DataSource.curateProposal() not implemented');
  }
  async extractSlice(_payload) {
    throw new Error('DataSource.extractSlice() not implemented');
  }
  async compileKit(_payload) {
    throw new Error('DataSource.compileKit() not implemented');
  }
}

/**
 * StaticJsonDataSource: reads static ./data/workspace-data.json with zero backend API.
 * Calibrations recorded in static mode are persisted to localStorage overlay so the
 * UI remains fully interactive offline.
 */
export class StaticJsonDataSource extends DataSource {
  constructor(dataUrl = './data/workspace-data.json') {
    super('static');
    this.dataUrl = dataUrl;
  }

  canMutate() {
    return false;
  }

  async loadWorkspace() {
    const res = await fetch(this.dataUrl, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`无法加载静态数据 (${res.status}): ${this.dataUrl}`);
    }
    const data = await res.json();
    return mergeLocalCalibrations(data);
  }

  async rebuild() {
    return this.loadWorkspace();
  }

  async submitCalibration(payload) {
    const local = readLocalCalibrations();
    const rec = {
      id: `LOCAL-${String(local.length + 1).padStart(3, '0')}`,
      recorded_at: new Date().toISOString(),
      target: String(payload.target || '').trim(),
      dimension: String(payload.dimension || '').trim(),
      direction: String(payload.direction || 'overestimate').trim(),
      archetypes: Array.isArray(payload.archetypes) && payload.archetypes.length ? payload.archetypes : ['*'],
      note: String(payload.note || '').trim(),
      local_only: true,
    };
    local.push(rec);
    writeLocalCalibrations(local);
    const workspace = await this.loadWorkspace();
    return { calibration: rec, workspace, persisted: 'local' };
  }

  async curateProposal() {
    throw new Error('静态只读模式不支持直接审批入账，请启动 serve_explorer.py 或使用 CLI');
  }

  async extractSlice() {
    throw new Error('静态只读模式不支持裁图入库，请启动 serve_explorer.py 或运行 kit_compiler.py extract-slice');
  }

  async compileKit() {
    return null; // Static mode falls back to pure in-memory store compiler
  }
}

/**
 * ServerDataSource: consumes the exact same WorkspaceData contract from serve_explorer.py
 * and dispatches domain mutations (rebuild, calibrate, curate).
 */
export class ServerDataSource extends DataSource {
  constructor(baseUrl = '') {
    super('server');
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  canMutate() {
    return true;
  }

  async loadWorkspace() {
    const res = await fetch(`${this.baseUrl}/data/workspace-data.json`, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`加载工作区数据失败 (${res.status})`);
    }
    return res.json();
  }

  async rebuild() {
    const res = await fetch(`${this.baseUrl}/actions/rebuild`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload.error || `重建失败 (${res.status})`);
    }
    return payload;
  }

  async submitCalibration(payload) {
    const res = await fetch(`${this.baseUrl}/actions/calibrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `写入校准失败 (${res.status})`);
    }
    return { calibration: data.calibration, workspace: data.workspace, persisted: 'server' };
  }

  async curateProposal(payload) {
    const res = await fetch(`${this.baseUrl}/actions/curate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `审批失败 (${res.status})`);
    }
    return { curated: data.curated, workspace: data.workspace };
  }

  async extractSlice(payload) {
    const res = await fetch(`${this.baseUrl}/actions/extract-slice`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `提取切片失败 (${res.status})`);
    }
    return { slice: data.slice, workspace: data.workspace };
  }

  async compileKit(payload) {
    const res = await fetch(`${this.baseUrl}/actions/compile-kit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `编译 Design Kit 失败 (${res.status})`);
    }
    return { kit: data.kit, workspace: data.workspace };
  }
}

/**
 * Auto-detects whether serve_explorer.py is backing this origin.
 * Falls back cleanly to StaticJsonDataSource on any static file host.
 */
export async function createAutoDataSource() {
  if (typeof window !== 'undefined' && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
    try {
      const res = await fetch('./health', { cache: 'no-store' });
      if (res.ok) {
        const info = await res.json();
        if (info && info.ok && info.mode === 'server') {
          return new ServerDataSource('');
        }
      }
    } catch {
      // Static server without /health — transparently fall back
    }
  }
  return new StaticJsonDataSource('./data/workspace-data.json');
}
