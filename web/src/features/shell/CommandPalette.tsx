import { getBuildPackDownloadUrl } from '@/shared/api/agentQueries';
import type { AgentTaskKind } from '@/shared/api/agentTypes';
import { buildLibraryPath, buildProductPath, buildWalkthroughPath } from '@/shared/routing/routes';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'cmdk';
import {
  Bookmark,
  Boxes,
  Code2,
  Compass,
  Download,
  Frame,
  Layers,
  Palette,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';

export interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  products: Array<{ id: string; title: string }>;
  activeProductId?: string;
  screens?: Array<{ screen_id: string; title: string }>;
  onDispatchAgent: (taskKind: AgentTaskKind) => void;
}

const ITEM_CLS =
  'flex cursor-pointer items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-[13px] text-[var(--text-2)] select-none transition-colors data-[selected=true]:bg-[var(--accent-soft)] data-[selected=true]:text-[var(--accent)]';

const GROUP_HEADING_CLS =
  '[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[10.5px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-[var(--muted)] [&_[cmdk-group-heading]]:uppercase';

export function CommandPalette({
  open,
  onOpenChange,
  products,
  activeProductId,
  screens,
  onDispatchAgent,
}: CommandPaletteProps) {
  const navigate = useNavigate();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const runAndClose = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  const productHref = activeProductId ? buildProductPath(activeProductId) : '/products';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#2a2620]/35 backdrop-blur-[3px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[16vh] left-1/2 z-50 w-[min(600px,94vw)] -translate-x-1/2 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)] outline-none"
        >
          <Dialog.Title className="sr-only">全局命令面板</Dialog.Title>
          <Command label="全局命令面板" className="flex flex-col">
            <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-2.5">
              <Search className="h-4 w-4 flex-none text-[var(--muted)]" />
              <Command.Input
                autoFocus
                placeholder="搜索工作台、切换切片、派发 OpenCode Agent 或导出交付包…"
                className="w-full bg-transparent text-[13.5px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
              <kbd className="hidden rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] sm:inline-block">
                ESC
              </kbd>
            </div>

            <Command.List className="max-h-[min(440px,62vh)] overflow-y-auto p-2">
              <Command.Empty className="py-8 text-center text-[12.5px] text-[var(--muted)]">
                未找到匹配的命令或切片
              </Command.Empty>

              {/* 1. 工作台切换 */}
              <Command.Group heading="工作台切换" className={GROUP_HEADING_CLS}>
                <Command.Item
                  value="工作台 产品设计 product workbench"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => navigate(productHref))}
                >
                  <span className="flex items-center gap-2.5">
                    <Frame className="h-4 w-4 opacity-80" />
                    <span>产品设计工作台</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">{productHref}</span>
                </Command.Item>
                <Command.Item
                  value="工作台 视觉素材 visual runs gallery canvas"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => navigate('/visual/runs'))}
                >
                  <span className="flex items-center gap-2.5">
                    <Palette className="h-4 w-4 opacity-80" />
                    <span>视觉与素材工作台</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">/visual/runs</span>
                </Command.Item>
                <Command.Item
                  value="工作台 参考资料库 references inspiration library"
                  className={ITEM_CLS}
                  onSelect={() =>
                    runAndClose(() =>
                      navigate(
                        buildLibraryPath(
                          'references',
                          activeProductId ? { product: activeProductId, scope: 'product' } : undefined,
                        ),
                      ),
                    )
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Bookmark className="h-4 w-4 opacity-80" />
                    <span>参考资料库</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">/library/references</span>
                </Command.Item>
                <Command.Item
                  value="工作台 活体组件库 components sandbox library"
                  className={ITEM_CLS}
                  onSelect={() =>
                    runAndClose(() =>
                      navigate(
                        buildLibraryPath(
                          'components',
                          activeProductId ? { product: activeProductId, scope: 'product' } : undefined,
                        ),
                      ),
                    )
                  }
                >
                  <span className="flex items-center gap-2.5">
                    <Boxes className="h-4 w-4 opacity-80" />
                    <span>活体组件库</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">/library/components</span>
                </Command.Item>
                <Command.Item
                  value="工作台 体验走查 walkthrough audit ux"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => navigate(buildWalkthroughPath()))}
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck className="h-4 w-4 opacity-80" />
                    <span>体验走查工作台</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">/walkthrough</span>
                </Command.Item>
                {products.map((p) => (
                  <Command.Item
                    key={p.id}
                    value={`产品 ${p.title} ${p.id}`}
                    className={ITEM_CLS}
                    onSelect={() => runAndClose(() => navigate(buildProductPath(p.id)))}
                  >
                    <span className="flex items-center gap-2.5">
                      <Layers className="h-4 w-4 opacity-80" />
                      <span>切换产品：{p.title}</span>
                    </span>
                    <span className="font-mono text-[11px] opacity-60">
                      {p.id === activeProductId ? '当前' : p.id}
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>

              {/* 2. 派发 OpenCode 专用 Agent */}
              <Command.Group heading="派发 OpenCode 专用 Agent" className={GROUP_HEADING_CLS}>
                <Command.Item
                  value="agent product-shaper shape-product 产品塑形 领域模型"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => onDispatchAgent('shape-product'))}
                >
                  <span className="flex items-center gap-2.5">
                    <Compass className="h-4 w-4 opacity-80" />
                    <span>product-shaper · 塑形产品底座与 Breadboard</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">shape-product</span>
                </Command.Item>
                <Command.Item
                  value="agent visual-director explore-visuals 视觉导演 4K 探索"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => onDispatchAgent('explore-visuals'))}
                >
                  <span className="flex items-center gap-2.5">
                    <Palette className="h-4 w-4 opacity-80" />
                    <span>visual-director · 4K 视觉发散与素材生产</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">explore-visuals</span>
                </Command.Item>
                <Command.Item
                  value="agent prototype-crafter craft-prototype 原型工匠 活原型 组件"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => onDispatchAgent('craft-prototype'))}
                >
                  <span className="flex items-center gap-2.5">
                    <Code2 className="h-4 w-4 opacity-80" />
                    <span>prototype-crafter · 构建可交互 HTML 活原型</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">craft-prototype</span>
                </Command.Item>
                <Command.Item
                  value="agent design-reviewer review-audit 设计评审 Lint 走查"
                  className={ITEM_CLS}
                  onSelect={() => runAndClose(() => onDispatchAgent('review-audit'))}
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck className="h-4 w-4 opacity-80" />
                    <span>design-reviewer · 因果 Lint 与体验评审</span>
                  </span>
                  <span className="font-mono text-[11px] opacity-60">review-audit</span>
                </Command.Item>
              </Command.Group>

              {/* 3. 切换切片 */}
              {activeProductId && screens && screens.length > 0 && (
                <Command.Group heading="切换切片" className={GROUP_HEADING_CLS}>
                  {screens.map((s) => (
                    <Command.Item
                      key={s.screen_id}
                      value={`切片 slice screen ${s.title} ${s.screen_id}`}
                      className={ITEM_CLS}
                      onSelect={() =>
                        runAndClose(() =>
                          navigate(
                            buildProductPath(activeProductId, { kind: 'slice', screenId: s.screen_id }),
                          ),
                        )
                      }
                    >
                      <span className="flex items-center gap-2.5">
                        <Frame className="h-4 w-4 opacity-80" />
                        <span>{s.title}</span>
                      </span>
                      <span className="font-mono text-[11px] opacity-60">{s.screen_id}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}

              {/* 4. 导出与工具 */}
              {activeProductId && (
                <Command.Group heading="导出与工具" className={GROUP_HEADING_CLS}>
                  <Command.Item
                    value="export download build-pack zip 导出 交付包"
                    className={ITEM_CLS}
                    onSelect={() =>
                      runAndClose(() => {
                        const url = getBuildPackDownloadUrl(activeProductId);
                        const link = document.createElement('a');
                        link.href = url;
                        link.download = '';
                        document.body.appendChild(link);
                        link.click();
                        link.remove();
                      })
                    }
                  >
                    <span className="flex items-center gap-2.5">
                      <Download className="h-4 w-4 opacity-80" />
                      <span>下载 Slice Build Pack (.zip)</span>
                    </span>
                    <span className="font-mono text-[11px] opacity-60">build-pack.zip</span>
                  </Command.Item>
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
