import { copyToClipboard } from '@/shared/api/client';
import {
  useServerConfigQuery,
  useTestConnectionMutation,
  useUpdateServerConfigMutation,
} from '@/shared/api/queries';
import type {
  ConnectionTestResult,
  GroupByMode,
  LayoutMode,
  PreviewBg,
  ServerConfigPatch,
  ServerConfigPayload,
} from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import {
  type PageSizeOption,
  type SpriteCardSize,
  type ThemeMode,
  usePrefsStore,
} from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { type SettingsSection, useUiStore } from '@/shared/store/uiStore';
import { BgSwatchPicker } from '@/shared/ui/BgSwatchPicker';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Eye,
  KeyRound,
  Loader2,
  Monitor,
  Moon,
  Network,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  INPUT_CLS,
  NumberField,
  SELECT_CLS,
  SectionHeader,
  Segmented,
  SettingRow,
  ToggleSwitch,
} from './SettingsControls';

type DefaultsTab = 'standard' | 'app_proto' | 'spirits_assets' | 'spirits_gif';

interface ServerDraft {
  provider: {
    base_url: string;
    api_key_input: string;
    clear_api_key: boolean;
    default_model: string;
    default_image_size: string;
    poll_interval: number;
    timeout: number;
  };
  gallery: {
    host: string;
    port: number;
    lan_ip: string;
    max_workers: number;
  };
  defaults: ServerConfigPayload['defaults'];
}

function buildDraft(cfg: ServerConfigPayload): ServerDraft {
  return {
    provider: {
      base_url: cfg.provider.base_url,
      api_key_input: '',
      clear_api_key: false,
      default_model: cfg.provider.default_model,
      default_image_size: cfg.provider.default_image_size,
      poll_interval: cfg.provider.poll_interval,
      timeout: cfg.provider.timeout,
    },
    gallery: {
      host: cfg.gallery.host,
      port: cfg.gallery.port,
      lan_ip: cfg.gallery.configured_lan_ip,
      max_workers: cfg.gallery.max_workers,
    },
    defaults: {
      standard: { ...cfg.defaults.standard },
      app_proto: { ...cfg.defaults.app_proto },
      spirits_assets: { ...cfg.defaults.spirits_assets },
      spirits_gif: { ...cfg.defaults.spirits_gif },
    },
  };
}

function isDraftDirty(draft: ServerDraft | null, cfg: ServerConfigPayload | undefined): boolean {
  if (!draft || !cfg) return false;
  if (draft.provider.api_key_input.trim().length > 0 || draft.provider.clear_api_key) return true;
  if (draft.provider.base_url.trim() !== cfg.provider.base_url) return true;
  if (draft.provider.default_model !== cfg.provider.default_model) return true;
  if (draft.provider.default_image_size !== cfg.provider.default_image_size) return true;
  if (draft.provider.poll_interval !== cfg.provider.poll_interval) return true;
  if (draft.provider.timeout !== cfg.provider.timeout) return true;
  if (draft.gallery.host.trim() !== cfg.gallery.host) return true;
  if (draft.gallery.port !== cfg.gallery.port) return true;
  if (draft.gallery.lan_ip.trim() !== cfg.gallery.configured_lan_ip) return true;
  if (draft.gallery.max_workers !== cfg.gallery.max_workers) return true;
  return JSON.stringify(draft.defaults) !== JSON.stringify(cfg.defaults);
}

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: SettingsSection; label: string; icon: ReactNode }>;
}> = [
  {
    heading: '个人偏好',
    items: [
      { id: 'appearance', label: '外观与浏览', icon: <Palette className="h-3.5 w-3.5" /> },
      { id: 'preview', label: '预览与画布', icon: <Eye className="h-3.5 w-3.5" /> },
    ],
  },
  {
    heading: '工作区配置',
    items: [
      { id: 'provider', label: '模型与服务', icon: <KeyRound className="h-3.5 w-3.5" /> },
      { id: 'defaults', label: '模式默认值', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
      { id: 'network', label: '网络与并发', icon: <Network className="h-3.5 w-3.5" /> },
    ],
  },
];

const DEFAULTS_TABS: Array<{ id: DefaultsTab; label: string }> = [
  { id: 'standard', label: '通用生图' },
  { id: 'app_proto', label: 'App 原型' },
  { id: 'spirits_assets', label: '透明素材包' },
  { id: 'spirits_gif', label: 'GIF 动效' },
];

const GROUP_BY_OPTIONS: Array<{ value: GroupByMode; label: string }> = [
  { value: 'none', label: '不聚合' },
  { value: 'group', label: '按项目分组' },
  { value: 'mode', label: '按模式' },
  { value: 'status', label: '按审阅状态' },
  { value: 'date', label: '按日期' },
];

export function SettingsModal() {
  const open = useUiStore((s) => s.settingsOpen);
  const section = useUiStore((s) => s.settingsSection);
  const closeSettings = useUiStore((s) => s.closeSettings);
  const setSection = useUiStore((s) => s.setSettingsSection);
  const showToast = useToastStore((s) => s.showToast);

  const prefs = usePrefsStore();
  const { data: serverData, isLoading: configLoading, error: configError } = useServerConfigQuery();
  const updateConfig = useUpdateServerConfigMutation();
  const testConn = useTestConnectionMutation();

  const [draft, setDraft] = useState<ServerDraft | null>(null);
  const [defaultsTab, setDefaultsTab] = useState<DefaultsTab>('standard');
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [restartNotice, setRestartNotice] = useState(false);
  const navButtonRefs = useRef<Partial<Record<SettingsSection, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (!open) return;
    navButtonRefs.current[section]?.scrollIntoView({
      behavior: 'smooth',
      inline: 'nearest',
      block: 'nearest',
    });
  }, [open, section]);

  useEffect(() => {
    if (open && serverData?.config) {
      setDraft(buildDraft(serverData.config));
      setTestResult(null);
    }
  }, [open, serverData?.config]);

  const dirty = useMemo(() => isDraftDirty(draft, serverData?.config), [draft, serverData?.config]);

  const beforeClose = async (): Promise<boolean> => {
    if (!dirty) return true;
    return confirmAction({
      title: '放弃未保存的服务端配置？',
      description: '你对模型、模式默认值或网络设置的修改尚未写入 config.toml。',
      confirmText: '放弃并关闭',
      cancelText: '继续编辑',
      variant: 'danger',
    });
  };

  const handleSave = async () => {
    if (!draft || !serverData?.config) return;
    const patch: ServerConfigPatch = {
      provider: {
        base_url: draft.provider.base_url.trim(),
        default_model: draft.provider.default_model,
        default_image_size: draft.provider.default_image_size,
        poll_interval: draft.provider.poll_interval,
        timeout: draft.provider.timeout,
        ...(draft.provider.clear_api_key
          ? { clear_api_key: true }
          : draft.provider.api_key_input.trim()
            ? { api_key: draft.provider.api_key_input.trim() }
            : {}),
      },
      gallery: {
        host: draft.gallery.host.trim(),
        port: draft.gallery.port,
        lan_ip: draft.gallery.lan_ip.trim(),
        max_workers: draft.gallery.max_workers,
      },
      defaults: draft.defaults,
    };
    try {
      const res = await updateConfig.mutateAsync(patch);
      setDraft(buildDraft(res.config));
      setRestartNotice(Boolean(res.restart_required));
      showToast(res.restart_required ? '配置已保存（网络变更需重启服务生效）' : '配置已保存并立即生效');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存配置失败');
    }
  };

  const handleDiscard = () => {
    if (serverData?.config) {
      setDraft(buildDraft(serverData.config));
      setTestResult(null);
    }
  };

  const handleTestConnection = async () => {
    if (!draft) return;
    setTestResult(null);
    try {
      const res = await testConn.mutateAsync({
        base_url: draft.provider.base_url.trim(),
        api_key: draft.provider.api_key_input.trim() || undefined,
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latency_ms: 0,
        status_code: null,
        message: err instanceof Error ? err.message : '探测请求失败',
      });
    }
  };

  const schema = serverData?.schema;
  const runtime = serverData?.runtime;
  const hasKey = Boolean(serverData?.config.provider.has_api_key);

  return (
    <ModalShell
      open={open}
      onOpenChange={(next) => {
        if (!next) closeSettings();
      }}
      beforeClose={beforeClose}
      title="设置"
      scope="dialog"
      contentClassName="w-[min(800px,95vw)] h-[min(640px,86vh)]"
    >
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Left Navigation */}
        <aside className="flex flex-none flex-col border-b border-[var(--border)] bg-[var(--panel-2)] md:w-[196px] md:border-r md:border-b-0">
          <div className="flex items-center justify-between px-4 py-3 md:pb-2">
            <span className="text-[14px] font-semibold text-[var(--text)]">设置</span>
            <button
              type="button"
              onClick={async () => {
                if (await beforeClose()) closeSettings();
              }}
              aria-label="关闭设置"
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)] md:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="no-scrollbar flex gap-1 overflow-x-auto px-3 pb-2.5 md:flex-1 md:flex-col md:gap-4 md:overflow-y-auto md:py-2">
            {NAV_GROUPS.map((grp) => (
              <div key={grp.heading} className="flex items-center gap-1 md:block">
                <div className="mb-1 hidden px-2.5 text-[10.5px] font-semibold tracking-[0.08em] text-[var(--muted)] uppercase md:block">
                  {grp.heading}
                </div>
                <div className="flex gap-1 md:flex-col md:gap-0.5">
                  {grp.items.map((item) => {
                    const active = section === item.id;
                    const showWarnDot = item.id === 'provider' && serverData && !hasKey;
                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          navButtonRefs.current[item.id] = el;
                        }}
                        type="button"
                        onClick={() => setSection(item.id)}
                        className={`flex cursor-pointer items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-left text-[12.5px] whitespace-nowrap transition-colors md:w-full ${
                          active
                            ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                            : 'text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                        }`}
                      >
                        <span className={active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}>
                          {item.icon}
                        </span>
                        <span className="flex-1">{item.label}</span>
                        {showWarnDot && (
                          <span
                            className="h-2 w-2 flex-none rounded-full bg-[var(--warning)]"
                            title="尚未配置 API Key"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          {serverData?.config.config_path && (
            <div className="hidden border-t border-[var(--border)] px-3.5 py-2.5 text-[10.5px] text-[var(--muted)] md:block">
              <div className="truncate font-mono" title={serverData.config.config_path}>
                {serverData.config.config_path.replace(/^\/home\/[^/]+/, '~')}
              </div>
            </div>
          )}
        </aside>

        {/* Right Content Area */}
        <div className="relative flex min-h-0 flex-1 flex-col bg-[var(--panel)]">
          <button
            type="button"
            onClick={async () => {
              if (await beforeClose()) closeSettings();
            }}
            aria-label="关闭设置"
            className="absolute top-3 right-3 z-10 hidden h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-3)] hover:text-[var(--text)] md:flex"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex-1 overflow-y-auto px-5 py-4 pb-20 sm:px-6">
            {section === 'appearance' && (
              <div>
                <SectionHeader
                  title="外观与浏览"
                  description="仅保存在当前浏览器，修改后立即生效"
                  action={
                    <Button
                      variant="subtle"
                      className="!px-2.5 !py-1 !text-[12px]"
                      onClick={() => {
                        prefs.resetSection(['theme', 'defaultLayout', 'defaultGroupBy', 'pageSize']);
                        showToast('已恢复外观与浏览默认设置');
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重置
                    </Button>
                  }
                />

                <SettingRow label="主题模式" hint="Warm Obsidian 暗色主题或暖白浅色主题，支持跟随系统">
                  <Segmented<ThemeMode>
                    value={prefs.theme}
                    onChange={(v) => prefs.setPref('theme', v)}
                    options={[
                      { value: 'light', label: '浅色', icon: <Sun className="h-3.5 w-3.5" /> },
                      { value: 'dark', label: '暗色', icon: <Moon className="h-3.5 w-3.5" /> },
                      { value: 'system', label: '系统', icon: <Monitor className="h-3.5 w-3.5" /> },
                    ]}
                  />
                </SettingRow>

                <SettingRow label="默认主视图" hint="打开工作台时优先进入网格总览还是无限画布">
                  <Segmented<LayoutMode>
                    value={prefs.defaultLayout}
                    onChange={(v) => prefs.setPref('defaultLayout', v)}
                    options={[
                      { value: 'grid', label: '网格' },
                      { value: 'canvas', label: '画布' },
                    ]}
                  />
                </SettingRow>

                <SettingRow label="默认列表聚合" hint="网格视图下 Run 卡片的初始分组方式">
                  <select
                    value={prefs.defaultGroupBy}
                    onChange={(e) => prefs.setPref('defaultGroupBy', e.target.value as GroupByMode)}
                    className={SELECT_CLS}
                  >
                    {GROUP_BY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </SettingRow>

                <SettingRow label="每页加载数量" hint="单次加载的 Run 卡片上限，图库较大时建议 30 或 60">
                  <Segmented<PageSizeOption>
                    value={prefs.pageSize}
                    onChange={(v) => prefs.setPref('pageSize', v)}
                    options={[
                      { value: 30, label: '30' },
                      { value: 60, label: '60' },
                      { value: 120, label: '120' },
                    ]}
                  />
                </SettingRow>
              </div>
            )}

            {section === 'preview' && (
              <div>
                <SectionHeader
                  title="预览与画布"
                  description="控制灯箱、素材包、GIF 播放器与画布创作栏的默认交互"
                  action={
                    <Button
                      variant="subtle"
                      className="!px-2.5 !py-1 !text-[12px]"
                      onClick={() => {
                        prefs.resetSection([
                          'transparentBg',
                          'opaqueBg',
                          'spriteCardSize',
                          'showSpriteGrid',
                          'gifPixelated',
                          'autoMatchMode',
                        ]);
                        showToast('已恢复预览与画布默认设置');
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重置
                    </Button>
                  }
                />

                <SettingRow label="透明素材默认底色" hint="精灵切图、GIF 动效与透明灯箱的初始检验底色">
                  <BgSwatchPicker
                    value={prefs.transparentBg}
                    onChange={(v: PreviewBg) => prefs.setPref('transparentBg', v)}
                  />
                </SettingRow>

                <SettingRow label="普通图默认底色" hint="标准图与 App 原型在灯箱与子画布中的默认底色">
                  <Segmented<'bg-light' | 'bg-dark'>
                    value={prefs.opaqueBg}
                    onChange={(v) => prefs.setPref('opaqueBg', v)}
                    options={[
                      { value: 'bg-light', label: '纯白底' },
                      { value: 'bg-dark', label: '暗黑底' },
                    ]}
                  />
                </SettingRow>

                <SettingRow label="素材包卡片尺寸" hint="精灵素材详情页默认卡片展示密度">
                  <Segmented<SpriteCardSize>
                    value={prefs.spriteCardSize}
                    onChange={(v) => prefs.setPref('spriteCardSize', v)}
                    options={[
                      { value: 'size-s', label: '小图' },
                      { value: 'size-m', label: '中图' },
                      { value: 'size-l', label: '大图' },
                    ]}
                  />
                </SettingRow>

                <SettingRow label="原图默认叠加切分网格" hint="查看精灵图集原图时默认显示网格切线">
                  <ToggleSwitch
                    checked={prefs.showSpriteGrid}
                    onChange={(v) => prefs.setPref('showSpriteGrid', v)}
                    ariaLabel="原图默认叠加切分网格"
                  />
                </SettingRow>

                <SettingRow
                  label="GIF 默认像素锐利渲染"
                  hint="开启后使用 nearest-neighbor 缩放，适合像素风动效"
                >
                  <ToggleSwitch
                    checked={prefs.gifPixelated}
                    onChange={(v) => prefs.setPref('gifPixelated', v)}
                    ariaLabel="GIF 默认像素锐利渲染"
                  />
                </SettingRow>

                <SettingRow
                  label="画布点选节点自动切换模式"
                  hint="选中节点作为参考图时，创作栏自动匹配该节点所属模式"
                >
                  <ToggleSwitch
                    checked={prefs.autoMatchMode}
                    onChange={(v) => prefs.setPref('autoMatchMode', v)}
                    ariaLabel="画布点选节点自动切换模式"
                  />
                </SettingRow>
              </div>
            )}

            {(section === 'provider' || section === 'defaults' || section === 'network') && configLoading && (
              <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-[var(--muted)]">
                <Loader2 className="h-4 w-4 animate-spin" />
                读取服务端配置中…
              </div>
            )}

            {(section === 'provider' || section === 'defaults' || section === 'network') && configError && (
              <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-4 text-[13px] text-[var(--danger)]">
                无法读取服务端配置：{(configError as Error).message}
              </div>
            )}

            {section === 'provider' && draft && serverData && (
              <div>
                <SectionHeader
                  title="模型与服务"
                  description="持久化到 config.toml，供画布生图、CLI 与 Agent 共享"
                />

                <SettingRow
                  label="API Base URL"
                  hint="OpenAI 兼容异步生图服务地址，例如 https://api.example.com/v1"
                  stacked
                >
                  <input
                    type="url"
                    value={draft.provider.base_url}
                    onChange={(e) =>
                      setDraft((d) =>
                        d ? { ...d, provider: { ...d.provider, base_url: e.target.value } } : d,
                      )
                    }
                    placeholder="https://api.example.com/v1"
                    className={`${INPUT_CLS} font-mono text-[12.5px]`}
                  />
                </SettingRow>

                <SettingRow
                  label="API Key"
                  hint={
                    draft.provider.clear_api_key
                      ? '保存后将清空已存储的密钥'
                      : hasKey
                        ? `当前已配置：${serverData.config.provider.api_key}（留空保存将保持不变）`
                        : '尚未配置密钥，配置后可直接在画布提交生成任务'
                  }
                  badge={
                    hasKey && !draft.provider.clear_api_key ? (
                      <span className="rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--success)]">
                        已配置
                      </span>
                    ) : (
                      <span className="rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--warning)]">
                        未配置
                      </span>
                    )
                  }
                  stacked
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={draft.provider.api_key_input}
                      onChange={(e) =>
                        setDraft((d) =>
                          d
                            ? {
                                ...d,
                                provider: {
                                  ...d.provider,
                                  api_key_input: e.target.value,
                                  clear_api_key: false,
                                },
                              }
                            : d,
                        )
                      }
                      placeholder={hasKey ? '输入新密钥以替换，留空则保留原值' : 'sk-...'}
                      autoComplete="off"
                      className={`${INPUT_CLS} flex-1 font-mono text-[12.5px]`}
                    />
                    <Button
                      variant="ghost"
                      className="!px-3 !py-1.5 !text-[12px]"
                      disabled={testConn.isPending}
                      onClick={() => void handleTestConnection()}
                    >
                      {testConn.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wifi className="h-3.5 w-3.5" />
                      )}
                      测试连接
                    </Button>
                  </div>
                  {testResult && (
                    <div
                      className={`mt-2 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] ${
                        testResult.ok
                          ? 'bg-[var(--success-soft)] text-[var(--success)]'
                          : testResult.warning
                            ? 'bg-[var(--warning-soft)] text-[var(--warning)]'
                            : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      }`}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 flex-none" />
                      ) : testResult.warning ? (
                        <AlertTriangle className="h-3.5 w-3.5 flex-none" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 flex-none" />
                      )}
                      <span>
                        {testResult.message}
                        {testResult.latency_ms > 0 ? ` · ${testResult.latency_ms}ms` : ''}
                      </span>
                    </div>
                  )}
                </SettingRow>

                <SettingRow label="默认模型" hint="新建生成任务未指定模型时使用的默认模型">
                  <select
                    value={draft.provider.default_model}
                    onChange={(e) =>
                      setDraft((d) =>
                        d ? { ...d, provider: { ...d.provider, default_model: e.target.value } } : d,
                      )
                    }
                    className={`${SELECT_CLS} font-mono text-[12px]`}
                  >
                    {(schema?.models ?? [draft.provider.default_model]).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </SettingRow>

                <SettingRow label="默认分辨率" hint="画布与 CLI 生图的默认输出清晰度">
                  <Segmented<string>
                    value={draft.provider.default_image_size}
                    onChange={(v) =>
                      setDraft((d) => (d ? { ...d, provider: { ...d.provider, default_image_size: v } } : d))
                    }
                    options={(schema?.image_sizes ?? ['1K', '2K', '4K']).map((s) => ({ value: s, label: s }))}
                  />
                </SettingRow>

                <SettingRow label="轮询间隔" hint="异步生图任务状态查询间隔（1–60 秒）">
                  <NumberField
                    value={draft.provider.poll_interval}
                    min={1}
                    max={60}
                    step={1}
                    suffix="秒"
                    onChange={(v) =>
                      setDraft((d) => (d ? { ...d, provider: { ...d.provider, poll_interval: v } } : d))
                    }
                  />
                </SettingRow>

                <SettingRow label="单任务超时" hint="等待远端生图完成的最长时间（30–3600 秒）">
                  <NumberField
                    value={draft.provider.timeout}
                    min={30}
                    max={3600}
                    step={30}
                    suffix="秒"
                    onChange={(v) =>
                      setDraft((d) => (d ? { ...d, provider: { ...d.provider, timeout: v } } : d))
                    }
                  />
                </SettingRow>
              </div>
            )}

            {section === 'defaults' && draft && schema && (
              <div>
                <SectionHeader
                  title="模式默认值"
                  description="配置各生成模式与后处理的默认参数，优先级低于单次请求显式传参"
                />

                <div className="mb-3 inline-flex flex-wrap gap-1 rounded-[10px] bg-[var(--panel-3)] p-1">
                  {DEFAULTS_TABS.map((t) => {
                    const active = defaultsTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDefaultsTab(t.id)}
                        className={`cursor-pointer rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
                          active
                            ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                {defaultsTab === 'standard' && (
                  <div>
                    <SettingRow label="默认画面比例" hint="标准生图未指定比例时的默认构图">
                      <select
                        value={draft.defaults.standard.aspect_ratio}
                        onChange={(e) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    standard: { ...d.defaults.standard, aspect_ratio: e.target.value },
                                  },
                                }
                              : d,
                          )
                        }
                        className={SELECT_CLS}
                      >
                        {schema.aspect_ratios.map((opt) => (
                          <option key={opt.value || 'auto'} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </SettingRow>

                    <SettingRow label="单次默认变体数" hint="每次标准生图默认并发产出张数（1–4）">
                      <Segmented<number>
                        value={draft.defaults.standard.count}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: { ...d.defaults, standard: { ...d.defaults.standard, count: v } },
                                }
                              : d,
                          )
                        }
                        options={[1, 2, 3, 4].map((n) => ({ value: n, label: `${n} 张` }))}
                      />
                    </SettingRow>
                  </div>
                )}

                {defaultsTab === 'app_proto' && (
                  <div>
                    <SettingRow label="默认美学方向" hint="自动模式在检测到自定义风格词时不会强行覆盖">
                      <select
                        value={draft.defaults.app_proto.aesthetic}
                        onChange={(e) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, aesthetic: e.target.value },
                                  },
                                }
                              : d,
                          )
                        }
                        className={SELECT_CLS}
                      >
                        {schema.aesthetics.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </SettingRow>

                    <SettingRow label="单屏独立出图" hint="每屏单独成图并以首屏作锚点锁定风格">
                      <ToggleSwitch
                        checked={draft.defaults.app_proto.one_image_per_screen}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, one_image_per_screen: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="单屏独立出图"
                      />
                    </SettingRow>

                    <SettingRow
                      label="附带组件状态图"
                      hint="额外生成模块交互状态切图（loading / empty / active）"
                    >
                      <ToggleSwitch
                        checked={draft.defaults.app_proto.with_block_states}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, with_block_states: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="附带组件状态图"
                      />
                    </SettingRow>

                    <SettingRow label="附带 4K 设计系统" hint="汇总全屏参考生成色板、排版与组件规范全景图">
                      <ToggleSwitch
                        checked={draft.defaults.app_proto.design_system}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, design_system: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="附带 4K 设计系统"
                      />
                    </SettingRow>

                    <SettingRow label="默认画框宽度" hint="移动端原型参考宽度（200–2000 px）">
                      <NumberField
                        value={draft.defaults.app_proto.frame_width}
                        min={200}
                        max={2000}
                        step={10}
                        suffix="px"
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, frame_width: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="切图容差" hint="自动裁剪原型 Frame 边缘的背景容差（0–120）">
                      <NumberField
                        value={draft.defaults.app_proto.slice_tolerance}
                        min={0}
                        max={120}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    app_proto: { ...d.defaults.app_proto, slice_tolerance: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>
                  </div>
                )}

                {defaultsTab === 'spirits_assets' && (
                  <div>
                    <SettingRow label="默认素材数量" hint="单次素材包默认切分数量（1–64，超过 20 自动分片）">
                      <NumberField
                        value={draft.defaults.spirits_assets.count}
                        min={1}
                        max={64}
                        suffix="枚"
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: { ...d.defaults.spirits_assets, count: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow
                      label="默认抠图底色策略"
                      hint="自动模式会根据浅色/发光主体智能切换绿幕或品红幕"
                    >
                      <select
                        value={draft.defaults.spirits_assets.bg_color}
                        onChange={(e) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: {
                                      ...d.defaults.spirits_assets,
                                      bg_color: e.target.value,
                                    },
                                  },
                                }
                              : d,
                          )
                        }
                        className={SELECT_CLS}
                      >
                        {schema.bg_colors.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </SettingRow>

                    <SettingRow label="抠图容差" hint="边缘洪水填充色差容忍度（0–120）">
                      <NumberField
                        value={draft.defaults.spirits_assets.tolerance}
                        min={0}
                        max={120}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: { ...d.defaults.spirits_assets, tolerance: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="边缘羽化" hint="抗溢色与柔和边缘羽化半径（0–48）">
                      <NumberField
                        value={draft.defaults.spirits_assets.feather}
                        min={0}
                        max={48}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: { ...d.defaults.spirits_assets, feather: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="裁切留白" hint="每枚切图四周保留透明边距（0–64 px）">
                      <NumberField
                        value={draft.defaults.spirits_assets.padding}
                        min={0}
                        max={64}
                        suffix="px"
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: { ...d.defaults.spirits_assets, padding: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="默认抠除内部空洞" hint="适合镂空环形图标，实心高光图标建议关闭">
                      <ToggleSwitch
                        checked={draft.defaults.spirits_assets.remove_holes}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_assets: { ...d.defaults.spirits_assets, remove_holes: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="默认抠除内部空洞"
                      />
                    </SettingRow>
                  </div>
                )}

                {defaultsTab === 'spirits_gif' && (
                  <div>
                    <SettingRow label="默认总帧数" hint="序列帧网格默认帧数（2–64）">
                      <NumberField
                        value={draft.defaults.spirits_gif.frames}
                        min={2}
                        max={64}
                        suffix="帧"
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, frames: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="默认帧延迟" hint="单帧停留时长（10–2000 ms，80ms ≈ 12.5 FPS）">
                      <NumberField
                        value={draft.defaults.spirits_gif.delay_ms}
                        min={10}
                        max={2000}
                        step={10}
                        suffix="ms"
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, delay_ms: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="帧对齐方式" hint="多帧合成时的定位基准">
                      <select
                        value={draft.defaults.spirits_gif.align}
                        onChange={(e) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, align: e.target.value },
                                  },
                                }
                              : d,
                          )
                        }
                        className={SELECT_CLS}
                      >
                        {schema.aligns.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </SettingRow>

                    <SettingRow label="首尾无缝衔接" hint="提示模型让末帧自然回落到首帧姿态">
                      <ToggleSwitch
                        checked={draft.defaults.spirits_gif.same_first_last}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, same_first_last: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="首尾无缝衔接"
                      />
                    </SettingRow>

                    <SettingRow label="默认往返循环（Ping-Pong）" hint="正播完再倒播，适合呼吸/浮动微动效">
                      <ToggleSwitch
                        checked={draft.defaults.spirits_gif.ping_pong}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, ping_pong: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="默认往返循环"
                      />
                    </SettingRow>

                    <SettingRow label="抠图容差" hint="序列帧背景抠图容差（0–120）">
                      <NumberField
                        value={draft.defaults.spirits_gif.tolerance}
                        min={0}
                        max={120}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, tolerance: v },
                                  },
                                }
                              : d,
                          )
                        }
                      />
                    </SettingRow>

                    <SettingRow label="抠除内部空洞" hint="移除角色/元素闭合区域内的背景残色">
                      <ToggleSwitch
                        checked={draft.defaults.spirits_gif.remove_holes}
                        onChange={(v) =>
                          setDraft((d) =>
                            d
                              ? {
                                  ...d,
                                  defaults: {
                                    ...d.defaults,
                                    spirits_gif: { ...d.defaults.spirits_gif, remove_holes: v },
                                  },
                                }
                              : d,
                          )
                        }
                        ariaLabel="抠除内部空洞"
                      />
                    </SettingRow>
                  </div>
                )}
              </div>
            )}

            {section === 'network' && draft && runtime && (
              <div>
                <SectionHeader title="网络与并发" description="控制画廊并发执行能力与局域网监听地址" />

                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[var(--muted)]">当前局域网访问地址</div>
                    <div className="truncate font-mono text-[13px] font-medium text-[var(--text)]">
                      {runtime.lan_url}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    className="!px-2.5 !py-1.5 !text-[12px]"
                    onClick={() => void copyToClipboard(runtime.lan_url, '已复制局域网地址')}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    复制地址
                  </Button>
                </div>

                {restartNotice && (
                  <div className="mb-3 rounded-xl border border-[var(--warning)]/35 bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning)]">
                    网络监听参数已写入 config.toml，重启 `genimages gallery` 后生效。
                  </div>
                )}

                <SettingRow label="后台生图并发数" hint="同时执行的画布生成任务上限（1–8），保存后立即生效">
                  <NumberField
                    value={draft.gallery.max_workers}
                    min={1}
                    max={8}
                    suffix="并发"
                    onChange={(v) =>
                      setDraft((d) => (d ? { ...d, gallery: { ...d.gallery, max_workers: v } } : d))
                    }
                  />
                </SettingRow>

                <SettingRow
                  label="监听地址（Host）"
                  hint="默认 0.0.0.0 允许局域网访问"
                  badge={
                    <span className="rounded-full bg-[var(--panel-3)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      重启生效
                    </span>
                  }
                >
                  <input
                    type="text"
                    value={draft.gallery.host}
                    onChange={(e) =>
                      setDraft((d) => (d ? { ...d, gallery: { ...d.gallery, host: e.target.value } } : d))
                    }
                    className={`${INPUT_CLS} w-36 font-mono text-[12.5px]`}
                  />
                </SettingRow>

                <SettingRow
                  label="监听端口（Port）"
                  hint="HTTP 服务端口（1–65535）"
                  badge={
                    <span className="rounded-full bg-[var(--panel-3)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      重启生效
                    </span>
                  }
                >
                  <NumberField
                    value={draft.gallery.port}
                    min={1}
                    max={65535}
                    onChange={(v) => setDraft((d) => (d ? { ...d, gallery: { ...d.gallery, port: v } } : d))}
                  />
                </SettingRow>

                <SettingRow
                  label="局域网 IP（可选）"
                  hint="留空则自动探测，服务器固定 IP 可手动填入"
                  badge={
                    <span className="rounded-full bg-[var(--panel-3)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      重启生效
                    </span>
                  }
                >
                  <input
                    type="text"
                    value={draft.gallery.lan_ip}
                    placeholder={serverData?.config.gallery.lan_ip || '自动探测'}
                    onChange={(e) =>
                      setDraft((d) => (d ? { ...d, gallery: { ...d.gallery, lan_ip: e.target.value } } : d))
                    }
                    className={`${INPUT_CLS} w-40 font-mono text-[12.5px]`}
                  />
                </SettingRow>
              </div>
            )}
          </div>

          {/* Dirty Bar for Server Config */}
          {dirty && (
            <div className="ui-pop absolute inset-x-4 bottom-3 z-20 flex items-center justify-between gap-3 rounded-xl border border-[var(--accent-border)] bg-[var(--panel-2)]/96 px-3.5 py-2.5 shadow-[var(--shadow-md)] backdrop-blur-md">
              <span className="text-[12.5px] font-medium text-[var(--text)]">服务端配置有未保存更改</span>
              <div className="flex items-center gap-2">
                <Button
                  variant="subtle"
                  className="!px-2.5 !py-1.5 !text-[12px]"
                  onClick={handleDiscard}
                  disabled={updateConfig.isPending}
                >
                  放弃
                </Button>
                <Button
                  variant="primary"
                  className="!px-3 !py-1.5 !text-[12px]"
                  onClick={() => void handleSave()}
                  disabled={updateConfig.isPending}
                >
                  {updateConfig.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  保存并生效
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
