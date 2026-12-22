import { DesignSystemTab } from '@/features/design-system/DesignSystemTab';
import { ProductBlueprintTab } from '@/features/design-system/ProductBlueprintTab';
import { ProductProfileTab } from '@/features/design-system/ProductProfileTab';
import { VisualContractTab } from '@/features/design-system/VisualContractTab';
import { defaultBuildPathForMode } from '@/features/design-system/model';
import { useGroupDesignQuery } from '@/shared/api/queries';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { type DesignDrawerTab, useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import {
  ArrowUpRight,
  FileCheck2,
  Layers,
  LayoutGrid,
  Link2,
  Loader2,
  Palette,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';

const TABS: Array<{ id: DesignDrawerTab; label: string; icon: ReactNode }> = [
  { id: 'product', label: '产品画像', icon: <SlidersHorizontal className="h-3.5 w-3.5 flex-none" /> },
  { id: 'prd', label: '产品蓝图', icon: <LayoutGrid className="h-3.5 w-3.5 flex-none" /> },
  { id: 'system', label: '视觉世界', icon: <Palette className="h-3.5 w-3.5 flex-none" /> },
  { id: 'contract', label: '视觉契约', icon: <FileCheck2 className="h-3.5 w-3.5 flex-none" /> },
];

export function DesignDrawer() {
  const group = useUiStore((s) => s.designDrawerGroup);
  const tab = useUiStore((s) => s.designDrawerTab);
  const close = useUiStore((s) => s.closeDesignDrawer);
  const setTab = useUiStore((s) => s.setDesignDrawerTab);
  const setWorkbench = useUiStore((s) => s.setWorkbench);

  const isOpen = Boolean(group);
  const { data: bundle, isLoading, isError, error } = useGroupDesignQuery(group);

  useKeyScope(
    'drawer',
    isOpen,
    (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        const tag = active.tagName.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || active.isContentEditable) {
          active.blur();
          return;
        }
      }
      close();
    },
    { allowInInput: true },
  );

  if (!isOpen || !group) return null;

  const surfaceMode = bundle?.product.surface_mode ?? 'operate';
  const buildPath = defaultBuildPathForMode(surfaceMode);
  const bindingCount = bundle?.visual_contract.bindings.length ?? 0;
  const screenCount = bundle?.prd?.screens?.length ?? 0;

  return (
    <dialog
      open
      aria-label={`${group} 设计规范`}
      className="fixed inset-0 z-[70] m-0 flex h-full max-h-none w-full max-w-none justify-end border-0 bg-transparent p-0"
    >
      <div onClick={close} className="fixed inset-0 bg-[#2a2620]/32 backdrop-blur-[2px]" />
      <aside className="relative z-10 flex h-full w-full max-w-[580px] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)]">
        <header className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
              <Layers className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <h2 className="m-0 truncate text-[14px] font-semibold text-[var(--text)]">{group}</h2>
                <span
                  className={`flex-none rounded-full border px-1.5 py-[1px] text-[10px] font-semibold ${
                    buildPath === 'comp-led'
                      ? 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]'
                      : 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]'
                  }`}
                >
                  {buildPath}
                </span>
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                分组设计规范 · Product / PRD / World / Contract
              </div>
            </div>
          </div>
          <Button variant="icon-ghost" onClick={close} title="关闭 (Esc)" aria-label="关闭设计规范抽屉">
            <X className="h-4 w-4" />
          </Button>
        </header>

        {bundle?.ssot_product_id && (
          <div className="flex flex-none items-center justify-between gap-2 border-b border-[var(--accent-border)]/60 bg-[var(--accent-soft)]/45 px-4 py-2 text-[11.5px]">
            <div className="flex min-w-0 items-center gap-1.5 text-[var(--text-2)]">
              <Link2 className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
              <span className="truncate">
                产品域由「
                <strong className="font-semibold text-[var(--text)]">{bundle.ssot_product_id}</strong>
                」实时驱动 (SSOT) · 此处维护视觉规范与契约
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                try {
                  window.localStorage.setItem('genimages:v32:active-product', bundle.ssot_product_id ?? '');
                } catch {
                  /* ignore */
                }
                close();
                setWorkbench('product');
              }}
              className="inline-flex h-6.5 flex-none cursor-pointer items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--panel)] px-2 text-[11px] font-medium whitespace-nowrap text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
            >
              <span>前往产品台</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        )}

        <div className="flex flex-none items-center gap-1 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2">
          <div className="inline-flex w-full items-center rounded-[10px] bg-[var(--panel-3)] p-0.5">
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[8px] px-2 py-1.5 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  {t.id === 'prd' && screenCount > 0 && (
                    <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-[0.5px] text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                      {screenCount}
                    </span>
                  )}
                  {t.id === 'contract' && bindingCount > 0 && (
                    <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-[0.5px] text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                      {bindingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-xs text-[var(--muted)]">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>加载分组设计规范…</span>
            </div>
          ) : isError || !bundle ? (
            <div className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-3 text-xs text-[var(--danger)]">
              加载失败：{error instanceof Error ? error.message : '未知错误'}
            </div>
          ) : tab === 'product' ? (
            <ProductProfileTab group={group} product={bundle.product} />
          ) : tab === 'prd' ? (
            <ProductBlueprintTab group={group} prd={bundle.prd ?? null} />
          ) : tab === 'system' ? (
            <DesignSystemTab
              group={group}
              defaultSurfaceMode={bundle.product.surface_mode}
              designSystem={bundle.design_system}
            />
          ) : (
            <VisualContractTab group={group} contract={bundle.visual_contract} />
          )}
        </div>
      </aside>
    </dialog>
  );
}
