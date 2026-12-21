# 第 1 轮盲审报告（Round 1 Audit）

## 实测验证（390×844 触屏视口）
- 看图器：`touch-action: none`、`overscroll-behavior: none` 生效；左滑切图（`1 / 109` → `2 / 109`）、双击缩放（`3.5×`）、下拉关闭均正常；移动端底色/胶片条入口可见；零控制台报错。
- 无限画布：`touch-action: none` 生效；双指捏合缩放（`20%` → `50%`）正常；无横向溢出。

## 代码与边界缺陷清单（1 P0 / 11 P1 / 4 P2）

### P0（阻塞）
1. **`CanvasStudio.tsx`**：双指捏合松开第 1 指交接给 `pan` 后，第 2 指在 3px 内抬起会误触发 `clearSelection()` 并跳过 `flushLayoutSave()`，导致每次正常双指缩放都清空选中节点且丢失视口保存。
   - 根因：`DragMode` 的 `pan` 变体未区分“从空白处开始平移”与“从 pinch 交接来的平移”。

### P1（高优先级）
2. **`CanvasStudio.tsx`**：节点拖拽中途按下第 2 指切入 pinch 时，直接覆写 `dragRef` 未 flush/回滚 `posOverrides`，导致被拖动的节点停在未保存状态。
3. **`CanvasStudio.tsx`**：单指 `pan`/`nodes`/`task`/`marquee` 未校验 `e.pointerId`，HUD/Composer 上的无关指针抬起会误终止拖拽并传入错误坐标。
4. **`CanvasStudio.tsx`**：3+ 指捏合抬起 1 指后剩余 `>= 2` 指时未重新锚定 `startMid`/`startDist`/`startViewport`，下次移动会出现视口跳变。
5. **`CanvasStudio.tsx`**：全局 `window` pointer 监听 `useEffect` 依赖了随节点拖拽每帧变化的 `positionedNodes`，导致拖拽时 60fps 反复解绑/重绑监听。
6. **`GalleryViewer.tsx`**：桌面端回归与无障碍问题——1× 态显示 `cursor-zoom-in` 但鼠标单击却在 270ms 后触发 `onSingleTap` 隐藏顶栏/底栏，且隐藏后按钮仍可 Tab 聚焦。应仅对触屏单击切换沉浸态（桌面端保持单击不隐藏工具栏），且隐藏态加 `inert` / `aria-hidden`。
7. **`Sidebar.tsx`**：移动端抽屉左滑关闭缺少 `touch-pan-y`、`pointerId` 跟踪与 `window` `pointerup` 兜底，手指滑出左边缘时在 iOS/Android 上丢失 `pointerup`。
8. **`useMediaStageGestures.ts`**：`resetTransform` 未清理 `singleTapTimerRef` 与 `lastTapRef`，且 `onPointerDown` 未取消待触发的 `singleTapTimerRef`，快速切图或慢速双击会误触发陈旧回调。
9. **`useMediaStageGestures.ts`**：`SWIPE_COMMIT_MS`（195ms）小于 `SETTLE_TRANSITION`（220ms）且 `resetTransform(false)` 在 `useEffect`（绘制后）运行，切图时会有 1 帧闪烁。应改用 `useLayoutEffect` 并在 `>= 220ms` 提交。
10. **`useMediaStageGestures.ts`**：`onWheel` 未按 `e.deltaMode` 归一化（Firefox 行滚动缩放过慢），也未跳过 `deltaY === 0` 的触控板横向滑动。
11. **`useMediaStageGestures.ts`**：`velocityRef` 在多指捏合时被污染，且未在停顿后衰减（滑动后停住再松手仍按旧速度误切图）。应仅在单指阶段采样并在 `now - lastSample.t > 80ms` 时归零速度。
12. **`useMediaStageGestures.ts`**：3+ 指捏合抬起 1 指后剩余 `>= 2` 指时未调用 `beginPinch()` 重锚，导致下一次移动缩放/位移跳变。

### P2（体验与无障碍细节）
13. **`GalleryViewer.tsx`**：`viewport-fit=cover` 下顶栏缺少 `pt-[env(safe-area-inset-top)]`，在 iOS 刘海/灵动岛屏可能贴顶。
14. **`GalleryViewer.tsx`**：移动端仅图标按钮缺少 `aria-label`。
15. **`CanvasStudio.tsx`**：移动端 HUD 图标按钮（适应、自动整理）缺少 `aria-label`。
16. **`ModalShell.tsx`**：`fullscreen` 容器不透明背景 `bg-[var(--bg)]` 会遮住 `GalleryViewer` 下拉关闭时的背景透明度渐变。
