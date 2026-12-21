# 第 2 轮盲审报告（Round 2 Audit）

## 实测验证（390×844 触屏视口）
- 看图器：触屏轻触正常切换沉浸态并设置 `aria-hidden`/`inert`；鼠标单击不再隐藏顶栏/底栏；下拉关闭生效。
- 侧边栏：向左滑出左边缘可可靠关闭。
- 零控制台报错、无横向溢出。

## 代码与边界缺陷清单（0 P0 / 2 P1 / 2 P2）

### P1（高优先级）
1. **`web/src/shared/gestures/useMediaStageGestures.ts:183`**：`applyVisuals(true)` 未取消 `scheduleVisuals()` 排队的 `rafRef.current`。同帧 `pointermove` → `pointerup` 会导致已排队的 rAF 随后执行 `applyVisuals(false)`，写回 `transition: 'none'` 吞掉回弹/切图过渡动画。
2. **`web/src/shared/gestures/useMediaStageGestures.ts:287`**：`useLayoutEffect` 仅依赖 `itemKey` 未依赖 `enabled`。`GalleryViewer` 执行 `suspend()` → `resume()`（同 `index`/`src`）后 DOM 重挂载为 1×，但 `transformRef`、`zoomScale` 与 `store.zoomed` 仍停留在缩放态且残留指针/计时器。

### P2（体验与无障碍细节）
3. **`web/src/features/canvas-studio/CanvasStudio.tsx:1112`**：`onPointerOver` 对触屏指针也设置了 `hoverId`，且点击空白处未清理，导致触屏点节点再点空白后节点操作浮栏残留。应仅在 `e.pointerType === 'mouse'` 时维护 `hoverId`。
4. **`web/src/features/gallery-viewer/GalleryViewer.tsx:589`**：两侧上一张/下一张按钮在 `!chromeVisible` 时仅设 `pointer-events-none opacity-0`，缺少 `inert={!chromeVisible}` 与 `aria-hidden={!chromeVisible}`。
