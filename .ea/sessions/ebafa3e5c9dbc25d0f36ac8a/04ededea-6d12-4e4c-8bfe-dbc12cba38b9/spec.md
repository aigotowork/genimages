# 移动端触屏操控与手势体验优化设计（Spec）

## 1. 现状排查与根因分析

排查 `web/src/` 后，定位到移动端体验卡顿、不跟手、缺少手势的核心根因：

### 1.1 图片查看器（`GalleryViewer.tsx` / `viewerStore.ts`）
1. **二态布尔缩放 + 原生 `overflow-auto` 滚动**：`viewerStore` 仅有 `zoomed: boolean`，放大后直接取消 `max-w/max-h` 依赖外层 `overflow-auto` 滚动。无连续缩放倍率、无双指捏合（Pinch-to-Zoom）、无双击落点锚点缩放、无单指平移与边界阻尼。
2. **无手势切图与下拉关闭**：切换图片只能点两侧固定箭头按钮（小屏遮挡画面）；缺少未缩放态横向跟手滑动切图（含邻图 peek 预视）与纵向拖拽关闭。
3. **缺少触控隔离**：舞台容器未设 `touch-action: none` 与 `overscroll-behavior: none`，图片未设 `draggable={false}`；双指捏合会触发浏览器整页缩放，拖拽会触发下拉刷新/边缘返回。
4. **误触与移动端功能缺失**：点击空白区直接 `close()`、单击图片直接 `toggleZoom()`，触屏极易误触；移动端隐藏了底色切换 `BgSwatchPicker`（透明精灵图无法验底）与胶片条入口。

### 1.2 无限画布（`CanvasStudio.tsx` / `CanvasNodeCard.tsx`）
1. **缺少 `touch-action: none` 与 `pointercancel` 清理**：移动端单指拖动画布时浏览器接管滚动触发 `pointercancel`，导致拖不动且 `isPanning` 状态残留。
2. **无双指捏合缩放与双指平移**：仅支持鼠标 `wheel` 缩放，触屏只能点右上角 `+`/`-` 按钮。
3. **触屏误拖节点**：节点拖拽 `moved` 阈值仅 `1.5px`，手指轻触选中极易误拖节点；双击开图在移动端不易触发。

### 1.3 全局移动视口与抽屉
1. `App.tsx` 与 `Sidebar.tsx` 使用 `h-screen`（`100vh`）而非 `h-dvh`，移动浏览器动态地址栏伸缩时会裁切底部区域；`index.html` 缺少 `viewport-fit=cover`。
2. 移动端侧边栏抽屉仅支持点遮罩或按钮关闭，缺少向左滑手势关闭。

---

## 2. 核心用户旅程与价值锚点

### 人类用户旅程（移动端 / 触屏平板）
1. **看图审阅流**：网格/画布/子画布/详情点开大图 → 左右顺滑跟手滑动切图（实时看到相邻图滑入） → 双指捏合以手指中点自由缩放、单指平移看细节、双击快速放大/复位 → 轻触切换沉浸态 → 下拉图片顺滑关闭 → 移动端可随时切底色、审阅通过/驳回、展开轻量胶片条。
2. **画布浏览与选参流**：移动端进入无限画布 → 单指顺滑平移画布不触发页面滚动 → 双指捏合以中点缩放并同步平移 → 轻触节点选中（不误拖）并通过浮层按钮一键看图/设为参考/查看详情。
3. **全局导航流**：视口高度贴合 `100dvh` 与安全区，无底部裁切；侧边栏支持左滑关闭。

### 协作 Agent 视角
- 保留所有 `viewerStore` 既有对外 API（`open/close/suspend/resume/next/prev/toggleZoom/goTo/cycleBg`）及键盘快捷键契约，不破坏现有单测与调用方。
- 新增手势数学与状态机抽离为纯函数领域模块，提供清晰类型契约与单元测试，便于后续扩展（如对比模式手势、子画布手势）。

### 价值锚点
- **V1 流畅度（60fps）**：手势跟手期间通过 `rAF` + GPU `translate3d/scale` 直接驱动 DOM，不触发 React 全树重渲染。
- **V2 操控直觉**：严格遵循移动端相册/画布手势心智模型（未缩放左右滑切图、下拉关闭；已缩放单指平移；任意态无缝双指捏合缩放；双击锚点缩放）。
- **V3 零冲突与防误触**：完整的 `touch-action` / `overscroll-behavior` 隔离、`pointercancel` 兜底、触屏 slop 阈值区分轻触与拖拽。
- **V4 桌面端无回归**：键盘快捷键、滚轮光标锚点缩放、拖拽平移、悬停箭头按钮与现有单测全部保持并增强。

---

## 3. 领域模型与接口契约

### 3.1 纯数学领域模块：`web/src/shared/gestures/viewportTransform.ts`
零 DOM 依赖，可独立单测：
- `Point { x: number; y: number }`
- `Size { width: number; height: number }`
- `Transform2D { scale: number; x: number; y: number }`
- `ViewerBounds { minScale: number; maxScale: number; rubberMinScale: number; rubberMaxScale: number }`
- 核心函数：
  - `rubberBand(overshoot: number, dimension: number, factor?: number): number`
  - `clampViewerPan(t: Transform2D, stage: Size, content: Size, allowOverscroll?: boolean): Transform2D`
  - `zoomAtPoint(t: Transform2D, nextScale: number, focal: Point, stage: Size, content: Size): Transform2D`
  - `computePinchTransform(start: Transform2D, startMid: Point, startDist: number, curMid: Point, curDist: number, stage: Size, content: Size, bounds: ViewerBounds): Transform2D`
  - `computeDoubleTapTransform(current: Transform2D, tapPoint: Point, stage: Size, content: Size, natural?: Size): Transform2D`
  - `resolveSwipeAction(dx: number, vx: number, stageWidth: number, canPrev: boolean, canNext: boolean): 'prev' | 'next' | 'stay'`
  - `resolveDismissAction(dy: number, vy: number, stageHeight: number): boolean`
  - `computeDismissProgress(dy: number, stageHeight: number): { progress: number; scale: number; backdropOpacity: number }`

### 3.2 图片舞台手势引擎：`web/src/shared/gestures/useMediaStageGestures.ts`
基于 W3C Pointer Events 的统一状态机：
- 状态：`idle | pending | pan | swipe-x | dismiss-y | pinch`
- 输入：`{ stageRef, trackRef, activeImgRef, backdropRef, canPrev, canNext, itemKey, onNext, onPrev, onClose, onSingleTap, onScaleChange }`
- 输出：命令式控制接口 `{ resetTransform, setScale, toggleZoom, zoomBy }` + 绑定到舞台的 pointer/wheel 处理器。
- 关键不变量：
  - 手势进行中通过 `requestAnimationFrame` 直接写 `trackRef` / `activeImgRef` / `backdropRef` 的 `transform` 与 `opacity`。
  - 仅在手势结束或跨越 `isZoomed` 阈值时通知 React 更新 UI 状态。
  - 双指按下随时从 `idle/pending/pan/swipe-x` 无缝切入 `pinch`；双指松开一指后平滑重设单指基点，不发生跳变。
  - 监听 `pointercancel` 与 `lostpointercapture`，保证状态机永远可回到 `idle`。
  - 切图（`itemKey` 变化）时自动复位变换并取消残留过渡。

### 3.3 画布多指触控协调：`web/src/shared/gestures/canvasPinch.ts`
纯函数 + 多指状态管理，服务 `CanvasStudio.tsx`：
- `computeCanvasPinchViewport(startVp, startMid, startDist, curMid, curDist, minZoom, maxZoom): CanvasViewport`
- 在 `CanvasStudio.tsx` 中跟踪 `activePointers: Map<number, Point>`：
  - 1 指在空白处 → 平移画布；2 指任意位置 → 无缝切入双指捏合缩放+双指平移（以双指中点为锚点）。
  - `pointercancel` 完整清理拖拽与多指状态。
  - 节点拖拽在 `pointerType === 'touch'` 时使用 `8px` 启动阈值，避免轻触误拖。

### 3.4 状态契约兼容（`viewerStore.ts`）
- 保留 `zoomed: boolean`、`toggleZoom()` 兼容既有测试与逻辑，同时增加 `setZoomed(zoomed: boolean)` 供连续手势缩放同步状态（`scale > 1.02` 即 `zoomed = true`）。

### 3.5 第 2 轮状态机与边界契约加固（对应 Round 1 盲审 1 P0 / 11 P1 / 4 P2）
- **画布指针所有权（`CanvasStudio.tsx`）**：
  - 单指变体（`pan`/`nodes`/`task`/`marquee`）均携带 `pointerId: number`，忽略非归属指针的移动/抬起。
  - `pan` 携带 `fromPinch?: boolean`；由双指捏合交接而来的单指平移在抬起时永不触发 `clearSelection()`，且始终 `flushLayoutSave(scope)`。
  - 节点拖拽中切入 `pinch` 前先将已移动节点的当前坐标写入 `pendingPositionsRef` 并 flush，避免状态悬空。
  - 3+ 指捏合抬起 1 指后若剩余 `>= 2` 指，立即调用 `beginCanvasPinch()` 重锚基准点。
  - `positionedNodes` 通过 `positionedNodesRef` 在全局 pointer 回调中读取，避免拖拽时 60fps 反复解绑/重绑 `window` 监听。
- **媒体舞台手势契约（`useMediaStageGestures.ts`）**：
  - `onSingleTap` 签名扩展为 `(pointerType: string) => void`，仅在 `pointerType !== 'mouse'` 时切换沉浸态，桌面端鼠标单击不再 270ms 后隐藏工具栏。
  - `resetTransform` 在 `useLayoutEffect` 中同步执行（绘制前清零 `track` 偏移，消除 1 帧闪烁），并同步清理 `singleTapTimerRef` 与 `lastTapRef`；`onPointerDown` 立即取消待触发的 `singleTapTimerRef`。
  - `SWIPE_COMMIT_MS` 设为 `220ms` 与 `SETTLE_TRANSITION`（220ms）对齐。
  - `onWheel` 按 `e.deltaMode`（`DOM_DELTA_LINE`×16、`DOM_DELTA_PAGE`×400）归一化，且 `deltaY === 0` 时直接返回不干扰触控板横向滑动。
  - 速度采样仅在单指阶段更新，且释放时若 `performance.now() - lastSample.t > 80ms` 则将速度归零，防止滑停后误切图。
  - 3+ 指捏合抬起 1 指后若剩余 `>= 2` 指，立即调用 `beginPinch()` 重锚。
- **移动端安全区、抽屉与无障碍（`GalleryViewer.tsx` / `Sidebar.tsx` / `ModalShell.tsx` / `CanvasStudio.tsx`）**：
  - `ModalShell` 支持 `contentBgClass`（默认 `bg-[var(--bg)]`），`GalleryViewer` 传入 `bg-transparent` 使下拉关闭时背景透明度渐变真实可见。
  - `GalleryViewer` 顶栏增加 `pt-[max(0.5rem,env(safe-area-inset-top))]`；隐藏态 header/footer 增加 `inert`（DOM 属性）与 `aria-hidden`，移动端纯图标按钮补齐 `aria-label`。
  - `Sidebar` 抽屉加 `touch-pan-y`，记录 `pointerId` 并通过 `window` `pointerup`/`pointercancel` 兜底，滑出左边缘也可可靠关闭。
  - `CanvasStudio` 移动端 HUD 图标按钮补齐 `aria-label`。

### 3.6 第 3 轮生命周期与细节收口（对应 Round 2 盲审 2 P1 / 2 P2）
- **rAF 与过渡动画互斥（`useMediaStageGestures.ts`）**：`applyVisuals` 调用时立即取消尚未执行的 `rafRef.current`，避免同帧 `pointermove` → `pointerup` 时排队 rAF 随后写回 `transition: 'none'` 吞掉回弹/切图动画。
- **挂起/恢复状态同步（`useMediaStageGestures.ts`）**：`useLayoutEffect` 同时监听 `itemKey` 与 `enabled`，确保 `GalleryViewer` `suspend()` → `resume()` 重挂载后变换与 `zoomed` 状态归零且无残留指针/计时器。
- **画布触屏悬停防残留（`CanvasStudio.tsx`）**：节点 `onPointerOver` 仅在 `e.pointerType === 'mouse'` 时更新 `hoverId`，避免触屏轻点后节点浮栏卡住。
- **看图器侧向导航按钮无障碍（`GalleryViewer.tsx`）**：左右切换按钮在 `!chromeVisible` 时同步设置 `inert` 与 `aria-hidden`。

### 3.7 第 4 轮最终收口（对应 Round 3 盲审 2 P1 / 2 P2）
- **`resume` 缩放态强制同步（`useMediaStageGestures.ts`）**：`reportScale(scale, force?)` 支持强制回调，`resetTransform` 调用 `reportScale(1, true)`，确保 `suspend()` → `resume()` 重挂载为 1× 时同步清零 `zoomScale` 与 `viewerStore.zoomed`，同时不破坏 `viewerStore.resume()` 既有单元测试契约。
- **看图器舞台背景跟随应用主题（`GalleryViewer.tsx`）**：将 `bg-[#edeae4] dark:bg-[#171614]` 替换为跟随 `data-theme` 的 CSS 变量，避免忽略手动浅/深色切换。
- **画布 `ResizeObserver` 稳定化（`CanvasStudio.tsx`）**：`fitView` 通过 `positionedNodesRef.current` 读取节点，`setSafeArea` 在 `top`/`bottom` 未变化时返回原引用，避免节点拖拽每帧重建观察器。
- **移动端收起态侧边栏隐藏聚焦（`Sidebar.tsx`）**：`!mobileSidebarOpen` 时添加 `max-md:invisible`，阻止键盘/读屏聚焦到屏外导航。

---

## 4. 模块划分与写权限边界

| 模块 | 独占可写路径 | 契约依赖 |
|---|---|---|
| 手势领域模型与单测 | `web/src/shared/gestures/viewportTransform.ts`, `web/src/shared/gestures/viewportTransform.test.ts`, `web/src/shared/gestures/canvasPinch.ts`, `web/src/shared/gestures/useMediaStageGestures.ts` | 无外部业务依赖 |
| 图片查看器升级 | `web/src/features/gallery-viewer/viewerStore.ts`, `web/src/features/gallery-viewer/GalleryViewer.tsx`, `web/src/features/gallery-viewer/viewerStore.test.ts` | 依赖 `viewportTransform`、`useMediaStageGestures` |
| 无限画布触屏升级 | `web/src/features/canvas-studio/CanvasStudio.tsx` | 依赖 `canvasPinch` |
| 全局移动端适配 | `web/index.html`, `web/src/app/index.css`, `web/src/app/App.tsx`, `web/src/features/sidebar/Sidebar.tsx`, `web/src/shared/ui/ModalShell.tsx` | 无 |

---

## 5. 验收标准

1. **单元测试**：`npm test` 全部通过，包含 `viewportTransform.test.ts` 覆盖捏合缩放锚点、边界约束、橡皮筋阻尼、双击缩放、横向滑动切图阈值、下拉关闭阈值、画布双指缩放计算，以及既有 17 项测试零回归。
2. **构建与静态检查**：`npm run typecheck`、`npm run lint`、`npm run build` 全部零错误通过。
3. **真实浏览器验证（含移动端视口 390×844）**：
   - 打开图片查看器：左右滑动切图跟手且可成功切换；双指捏合/滚轮/双击缩放流畅无页面缩放串扰；放大后单指拖拽平移平滑；下拉可关闭；沉浸态与底色/胶片条在移动端可用。
   - 打开无限画布：舞台具备 `touch-action: none`；单指平移与双指捏合缩放正常工作；轻触节点不误拖。
   - 全局布局在 390×844 下无横向溢出与 `100vh` 裁切。
